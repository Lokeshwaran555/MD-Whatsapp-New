import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { Server as SocketIO } from 'socket.io';
import pino from 'pino';

import { startWhatsApp, sendMessage, getQRDataUrl, getConnectionState, syncAllChats } from './whatsapp.js';
import { supabase } from './supabase.js';
import { generateReply, generateContactContext } from './ai.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const log = pino({ level: process.env.LOG_LEVEL || 'info' });

const app = express();
app.use(express.json());

const server = http.createServer(app);
const io = new SocketIO(server, { cors: { origin: '*' } });

// ─── Rate limiter ─────────────────────────────────────────────────────────────
const rateLimitMap = new Map();
function rateLimit(key, windowMs = 10_000) {
  const now = Date.now();
  const last = rateLimitMap.get(key) || 0;
  if (now - last < windowMs) return false;
  rateLimitMap.set(key, now);
  return true;
}

// ─── 90-day message cleanup (runs once on boot) ───────────────────────────────
async function cleanupOldMessages() {
  try {
    const cutoff = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();
    const { count } = await supabase
      .from('messages')
      .delete()
      .lt('timestamp', cutoff)
      .select('id', { count: 'exact', head: true });
    if (count > 0) log.info(`Cleaned up ${count} messages older than 90 days`);
  } catch (err) {
    log.warn({ err: err.message }, 'Cleanup failed');
  }
}

// ─── API routes ───────────────────────────────────────────────────────────────

app.get('/api/health', (_req, res) => res.json({ ok: true }));

app.get('/api/status', (_req, res) => {
  res.json({ whatsapp: getConnectionState(), qr: getQRDataUrl() });
});

// Manual sync trigger
app.post('/api/sync', async (_req, res) => {
  try {
    await syncAllChats({ supabase, io, log });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// All contacts with conversations
app.get('/api/contacts', async (_req, res) => {
  const { data, error } = await supabase
    .from('contacts')
    .select('*, conversations(*)')
    .order('updated_at', { ascending: false });
  if (error) return res.status(500).json({ error: error.message });
  res.json(data || []);
});

// Search contacts by name, number, company, region
app.get('/api/contacts/search', async (req, res) => {
  const { q } = req.query;
  if (!q) return res.json([]);
  const { data, error } = await supabase
    .from('contacts')
    .select('*, conversations(*)')
    .or(`name.ilike.%${q}%,number.ilike.%${q}%,company.ilike.%${q}%,region.ilike.%${q}%,designation.ilike.%${q}%`)
    .order('tag', { ascending: true })
    .limit(20);
  if (error) return res.status(500).json({ error: error.message });
  res.json(data || []);
});

// Update category — emits real-time update immediately
app.patch('/api/contacts/:id/category', async (req, res) => {
  const { id } = req.params;
  const { category } = req.body;
  if (![null, 'personal', 'official'].includes(category)) {
    return res.status(400).json({ error: 'invalid category' });
  }
  const { data, error } = await supabase
    .from('contacts').update({ category }).eq('id', id).select().single();
  if (error) return res.status(500).json({ error: error.message });
  // Emit immediately so frontend updates without refresh
  io.emit('contact_updated', data);
  res.json(data);
});

// Update contact fields (tag, name, designation, company, region, bio, notes, preferred_form, cadence_days)
app.patch('/api/contacts/:id', async (req, res) => {
  const { id } = req.params;
  const allowed = ['name', 'designation', 'company', 'region', 'tag', 'bio', 'notes', 'preferred_form', 'cadence_days'];
  const updates = {};
  for (const k of allowed) if (k in req.body) updates[k] = req.body[k];
  if (Object.keys(updates).length === 0) {
    return res.status(400).json({ error: 'no valid fields' });
  }
  const { data, error } = await supabase
    .from('contacts').update(updates).eq('id', id).select().single();
  if (error) return res.status(500).json({ error: error.message });
  io.emit('contact_updated', data);
  res.json(data);
});

// Generate AI context for a VVIP contact (EA fills in details, AI builds profile)
app.post('/api/contacts/:id/enrich', async (req, res) => {
  const { id } = req.params;
  const { data: contact } = await supabase.from('contacts').select('*').eq('id', id).single();
  if (!contact) return res.status(404).json({ error: 'not found' });

  // Get recent messages for context
  const { data: msgs } = await supabase
    .from('messages')
    .select('body, direction, timestamp')
    .eq('contact_id', id)
    .order('timestamp', { ascending: false })
    .limit(10);

  const context = await generateContactContext(contact, msgs || []);
  res.json({ context });
});

// Dismiss a reply
app.post('/api/replies/:id/dismiss', async (req, res) => {
  const { id } = req.params;
  const { error } = await supabase
    .from('ai_replies').update({ status: 'dismissed' }).eq('id', id);
  if (error) return res.status(500).json({ error: error.message });
  res.json({ ok: true });
});

// Save as draft (don't send yet)
app.post('/api/replies/:id/draft', async (req, res) => {
  const { id } = req.params;
  const { draftText } = req.body;
  if (!draftText?.trim()) return res.status(400).json({ error: 'empty draft' });
  const { data, error } = await supabase
    .from('ai_replies')
    .update({ draft_reply: draftText.trim(), status: 'drafted' })
    .eq('id', id)
    .select().single();
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

// Send (approve & send)
app.post('/api/replies/:id/send', async (req, res) => {
  const { id } = req.params;
  if (!rateLimit(`send:${id}`)) {
    return res.status(429).json({ error: 'too many requests' });
  }

  const { approvedText } = req.body;
  const { data: reply, error: e1 } = await supabase
    .from('ai_replies')
    .select('*, conversations(*, contacts(*))')
    .eq('id', id).single();
  if (e1 || !reply) return res.status(404).json({ error: 'reply not found' });
  if (reply.status === 'sent') return res.status(409).json({ error: 'already sent' });

  const contact = reply.conversations.contacts;
  if (contact.category === 'personal') {
    return res.status(403).json({ error: 'cannot send to personal contact' });
  }

  const finalText = (approvedText || reply.draft_reply || reply.suggested_reply || '').trim();
  if (!finalText) return res.status(400).json({ error: 'empty reply' });

  try {
    await sendMessage(contact.number, finalText);
  } catch (err) {
    log.error({ err: err.message }, 'WhatsApp send failed');
    return res.status(500).json({ error: 'whatsapp send failed' });
  }

  await supabase.from('messages').insert({
    conversation_id: reply.conversation_id,
    contact_id: contact.id,
    direction: 'outgoing',
    body: finalText
  });

  await supabase.from('ai_replies').update({
    approved_reply: finalText, status: 'sent'
  }).eq('id', id);

  await supabase.from('conversations').update({
    status: 'done', unread_count: 0,
    last_message_preview: `You: ${finalText.slice(0, 60)}`
  }).eq('id', reply.conversation_id);

  // Update last_contact_at on contact
  await supabase.from('contacts').update({
    last_contact_at: new Date().toISOString()
  }).eq('id', contact.id);

  res.json({ ok: true });
});

// Regenerate AI suggestion
app.post('/api/replies/:id/regenerate', async (req, res) => {
  const { id } = req.params;
  const { data: reply, error: e1 } = await supabase
    .from('ai_replies')
    .select('*, conversations(*, contacts(*))')
    .eq('id', id).single();
  if (e1 || !reply) return res.status(404).json({ error: 'not found' });

  const { data: msg } = await supabase
    .from('messages').select('body').eq('id', reply.message_id).single();

  const contact = reply.conversations.contacts;
  const messageBody = msg?.body || '';
  const newSuggestion = await generateReply(contact, messageBody);

  await supabase.from('ai_replies').update({ suggested_reply: newSuggestion }).eq('id', id);
  res.json({ suggested_reply: newSuggestion });
});

// Get pending (unacknowledged) replies for main board
app.get('/api/pending', async (_req, res) => {
  const { data, error } = await supabase
    .from('ai_replies')
    .select('*, conversations(*, contacts(*))')
    .in('status', ['pending', 'drafted'])
    .order('created_at', { ascending: false })
    .limit(50);
  if (error) return res.status(500).json({ error: error.message });

  // Filter out personal contacts
  const filtered = (data || []).filter(r =>
    r.conversations?.contacts?.category !== 'personal'
  );
  res.json(filtered);
});

// ─── Static frontend ──────────────────────────────────────────────────────────
const publicDir = path.join(__dirname, '..', '..', 'public');
app.use(express.static(publicDir));
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api') || req.path.startsWith('/socket.io')) return next();
  res.sendFile(path.join(publicDir, 'index.html'));
});

// ─── Incoming WhatsApp message handler ───────────────────────────────────────
async function handleIncomingMessage({ number, name, body, msgId }) {
  // Upsert contact
  const { data: existing } = await supabase
    .from('contacts').select('*').eq('number', number).maybeSingle();

  let contact = existing;
  if (!contact) {
    const { data: created } = await supabase
      .from('contacts')
      .insert({ number, name: name || number, resolved_name: name })
      .select().single();
    contact = created;
    io.emit('contact_created', contact);
  } else if (name && name !== number && !contact.resolved_name) {
    const { data: updated } = await supabase
      .from('contacts')
      .update({ resolved_name: name, name: contact.name || name })
      .eq('id', contact.id).select().single();
    contact = updated || contact;
    io.emit('contact_updated', contact);
  }

  // Upsert conversation
  let { data: conv } = await supabase
    .from('conversations').select('*').eq('contact_id', contact.id).maybeSingle();

  if (!conv) {
    const { data: created } = await supabase.from('conversations').insert({
      contact_id: contact.id,
      status: 'pending',
      last_message_at: new Date().toISOString(),
      last_message_preview: body,
      unread_count: 1
    }).select().single();
    conv = created;
  } else {
    const { data: updated } = await supabase.from('conversations').update({
      status: conv.status === 'done' ? 'pending' : conv.status,
      last_message_at: new Date().toISOString(),
      last_message_preview: body,
      unread_count: (conv.unread_count || 0) + 1
    }).eq('id', conv.id).select().single();
    conv = updated;
  }

  // Save message
  const { data: msg } = await supabase.from('messages').insert({
    conversation_id: conv.id,
    contact_id: contact.id,
    direction: 'incoming',
    body,
    whatsapp_msg_id: msgId
  }).select().single();

  // Personal — silent
  if (contact.category === 'personal') {
    log.info({ contact: contact.name }, 'Personal — silent');
    io.emit('conversation_updated', conv);
    return;
  }

  // Generate AI reply for official + uncategorized
  const suggestion = await generateReply(contact, body);
  const { data: aiReply } = await supabase.from('ai_replies').insert({
    conversation_id: conv.id,
    message_id: msg.id,
    suggested_reply: suggestion,
    status: 'pending'
  }).select().single();

  io.emit('new_message', { contact, conversation: conv, message: msg, aiReply });
  log.info({ from: contact.name }, 'new_message emitted');
}

// ─── Socket.IO ────────────────────────────────────────────────────────────────
io.on('connection', (socket) => {
  socket.emit('status', { whatsapp: getConnectionState(), qr: getQRDataUrl() });
});

// ─── Boot ─────────────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 3001;
server.listen(PORT, () => log.info(`▶ Server on :${PORT}`));

// Run 90-day cleanup on boot
cleanupOldMessages();

startWhatsApp({
  onMessage: handleIncomingMessage,
  onStatusChange: (state) => {
    io.emit('status', { whatsapp: state, qr: getQRDataUrl() });
  },
  onSyncReady: () => syncAllChats({ supabase, io, log }),
  log
}).catch(err => log.error({ err: err.message }, 'WhatsApp failed to start'));
