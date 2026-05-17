import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { Server as SocketIO } from 'socket.io';
import pino from 'pino';

import { startWhatsApp, sendMessage, getQRDataUrl, getConnectionState, syncAllChats } from './whatsapp.js';
import { supabase } from './supabase.js';
import { generateReply, generateReplyOptions, generateContactBrief, searchPersonApify, AVAILABLE_MODELS, setActiveModel, getActiveModel } from './ai.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const log = pino({ level: process.env.LOG_LEVEL || 'info' });

const PERSONAL_PASSWORD = process.env.PERSONAL_UNLOCK_PASSWORD || 'MD2024';

const app = express();
app.use(express.json());
const server = http.createServer(app);
const io = new SocketIO(server, { cors: { origin: '*' } });

// ─── Rate limiter ─────────────────────────────────────────────────────────────
const rlMap = new Map();
function rateLimit(key, ms = 10000) {
  const now = Date.now();
  if (now - (rlMap.get(key) || 0) < ms) return false;
  rlMap.set(key, now);
  return true;
}

// ─── 90-day cleanup ───────────────────────────────────────────────────────────
async function cleanupOldMessages() {
  try {
    const cutoff = new Date(Date.now() - 90 * 864e5).toISOString();
    await supabase.from('messages').delete().lt('timestamp', cutoff);
    log.info('90-day cleanup done');
  } catch (err) {
    log.warn({ err: err.message }, 'Cleanup failed');
  }
}

// ─── Routes ───────────────────────────────────────────────────────────────────

app.get('/api/health', (_req, res) => res.json({ ok: true }));

// Model selector
app.get('/api/models', (_req, res) => {
  res.json({ models: AVAILABLE_MODELS, active: getActiveModel() });
});

app.post('/api/models/select', (req, res) => {
  const { modelId } = req.body;
  if (setActiveModel(modelId)) {
    res.json({ ok: true, active: modelId });
  } else {
    res.status(400).json({ error: 'Unknown model' });
  }
});
app.get('/api/status', (_req, res) =>
  res.json({ whatsapp: getConnectionState(), qr: getQRDataUrl() }));

// Verify personal password
app.post('/api/auth/personal', (req, res) => {
  const { password } = req.body;
  if (password === PERSONAL_PASSWORD) {
    res.json({ ok: true });
  } else {
    res.status(401).json({ error: 'Wrong password' });
  }
});

app.post('/api/sync', async (_req, res) => {
  syncAllChats({ supabase, io, log }).catch(() => {});
  res.json({ ok: true });
});

// All contacts with conversations
app.get('/api/contacts', async (_req, res) => {
  const { data, error } = await supabase
    .from('contacts').select('*, conversations(*)')
    .order('updated_at', { ascending: false });
  if (error) return res.status(500).json({ error: error.message });
  res.json(data || []);
});

// Search contacts
app.get('/api/contacts/search', async (req, res) => {
  const { q } = req.query;
  if (!q) return res.json([]);
  const { data, error } = await supabase
    .from('contacts')
    .select('*, conversations(*)')
    .or(`name.ilike.%${q}%,number.ilike.%${q}%,company.ilike.%${q}%,region.ilike.%${q}%,designation.ilike.%${q}%`)
    .limit(20);
  if (error) return res.status(500).json({ error: error.message });
  res.json(data || []);
});

// Messages for a contact (last 90 days)
app.get('/api/contacts/:id/messages', async (req, res) => {
  const cutoff = new Date(Date.now() - 90 * 864e5).toISOString();
  const { data, error } = await supabase
    .from('messages')
    .select('*')
    .eq('contact_id', req.params.id)
    .gte('timestamp', cutoff)
    .order('timestamp', { ascending: false })
    .limit(100);
  if (error) return res.status(500).json({ error: error.message });
  res.json(data || []);
});

// Update category
app.patch('/api/contacts/:id/category', async (req, res) => {
  const { id } = req.params;
  const { category } = req.body;
  if (![null, 'personal', 'official'].includes(category))
    return res.status(400).json({ error: 'invalid category' });
  const { data, error } = await supabase
    .from('contacts').update({ category }).eq('id', id).select().single();
  if (error) return res.status(500).json({ error: error.message });
  io.emit('contact_updated', data);
  res.json(data);
});

// Update contact fields
app.patch('/api/contacts/:id', async (req, res) => {
  const allowed = ['name', 'designation', 'company', 'region', 'tag', 'bio', 'notes', 'preferred_form', 'cadence_days'];
  const updates = {};
  for (const k of allowed) if (k in req.body) updates[k] = req.body[k];
  if (!Object.keys(updates).length) return res.status(400).json({ error: 'no valid fields' });
  const { data, error } = await supabase
    .from('contacts').update(updates).eq('id', req.params.id).select().single();
  if (error) return res.status(500).json({ error: error.message });
  io.emit('contact_updated', data);
  res.json(data);
});

// Generate AI brief
app.post('/api/contacts/:id/brief', async (req, res) => {
  const { data: contact } = await supabase.from('contacts').select('*').eq('id', req.params.id).single();
  if (!contact) return res.status(404).json({ error: 'not found' });
  const { data: msgs } = await supabase
    .from('messages').select('body,direction,timestamp')
    .eq('contact_id', req.params.id)
    .order('timestamp', { ascending: false }).limit(10);
  const { apifyData } = req.body || {};
  const brief = await generateContactBrief(contact, msgs || [], apifyData);
  res.json({ brief });
});

// Apify web search
app.post('/api/search/person', async (req, res) => {
  const { query } = req.body;
  if (!query) return res.status(400).json({ error: 'query required' });
  const results = await searchPersonApify(query);
  res.json({ results: results || [] });
});

// Get pending — ALL unacknowledged (pending + drafted)
// NOTE: dismissed replies are excluded. Board is permanent until replied or dismissed.
app.get('/api/pending', async (_req, res) => {
  const { data, error } = await supabase
    .from('ai_replies')
    .select('*, conversations(*, contacts(*))')
    .in('status', ['pending', 'drafted'])
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) return res.status(500).json({ error: error.message });
  // Filter out personal contacts
  const filtered = (data || []).filter(r => r.conversations?.contacts?.category !== 'personal');
  res.json(filtered);
});

// Dismiss — marks as dismissed but keeps in DB
// FIX: dismiss now just hides from current session popup, does NOT remove from board
// Board only removes when status = 'sent'
app.post('/api/replies/:id/dismiss', async (req, res) => {
  const { id } = req.params;
  // Only dismiss from popup — don't change board status
  // The board shows pending + drafted, so we keep it as pending
  // Just return ok so popup closes
  res.json({ ok: true });
});

// Permanently dismiss from board (explicit user action on board)
app.post('/api/replies/:id/dismiss-board', async (req, res) => {
  const { id } = req.params;
  await supabase.from('ai_replies').update({ status: 'dismissed' }).eq('id', id);
  // Also mark conversation as done
  const { data: reply } = await supabase.from('ai_replies').select('conversation_id').eq('id', id).single();
  if (reply) {
    await supabase.from('conversations').update({ status: 'done' }).eq('id', reply.conversation_id);
  }
  res.json({ ok: true });
});

// Save draft
app.post('/api/replies/:id/draft', async (req, res) => {
  const { draftText } = req.body;
  if (!draftText?.trim()) return res.status(400).json({ error: 'empty draft' });
  const { data, error } = await supabase
    .from('ai_replies')
    .update({ draft_reply: draftText.trim(), status: 'drafted' })
    .eq('id', req.params.id).select().single();
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

// Send reply
app.post('/api/replies/:id/send', async (req, res) => {
  const { id } = req.params;
  if (!rateLimit(`send:${id}`)) return res.status(429).json({ error: 'too many requests' });

  const { approvedText } = req.body;
  const { data: reply, error: e1 } = await supabase
    .from('ai_replies').select('*, conversations(*, contacts(*))')
    .eq('id', id).single();
  if (e1 || !reply) return res.status(404).json({ error: 'not found' });
  if (reply.status === 'sent') return res.status(409).json({ error: 'already sent' });

  const contact = reply.conversations.contacts;
  if (contact.category === 'personal') return res.status(403).json({ error: 'personal contact' });

  const finalText = (approvedText || reply.draft_reply || reply.suggested_reply || '').trim();
  if (!finalText) return res.status(400).json({ error: 'empty reply' });

  try { await sendMessage(contact.number, finalText); }
  catch (err) {
    log.error({ err: err.message }, 'Send failed');
    return res.status(500).json({ error: 'whatsapp send failed' });
  }

  await Promise.all([
    supabase.from('messages').insert({
      conversation_id: reply.conversation_id,
      contact_id: contact.id,
      direction: 'outgoing', body: finalText
    }),
    supabase.from('ai_replies').update({ approved_reply: finalText, status: 'sent' }).eq('id', id),
    supabase.from('conversations').update({
      status: 'done', unread_count: 0,
      last_message_preview: `You: ${finalText.slice(0, 80)}`
    }).eq('id', reply.conversation_id),
    supabase.from('contacts').update({ last_contact_at: new Date().toISOString() }).eq('id', contact.id),
  ]);

  io.emit('reply_sent', { replyId: id, contactId: contact.id });
  res.json({ ok: true });
});

// Regenerate — returns 3 fresh options
app.post('/api/replies/:id/regenerate', async (req, res) => {
  const { data: reply } = await supabase
    .from('ai_replies').select('*, conversations(*, contacts(*))')
    .eq('id', req.params.id).single();
  if (!reply) return res.status(404).json({ error: 'not found' });

  const { data: msg } = await supabase
    .from('messages').select('body').eq('id', reply.message_id).single();
  const { data: prevMsgs } = await supabase
    .from('messages').select('body,direction')
    .eq('conversation_id', reply.conversation_id)
    .order('timestamp', { ascending: false }).limit(6);

  const contact = reply.conversations.contacts;
  const options = await generateReplyOptions(contact, msg?.body || '', prevMsgs || []);
  await supabase.from('ai_replies').update({ suggested_reply: options[0] }).eq('id', reply.id);
  res.json({ options });
});

// ─── Static frontend ──────────────────────────────────────────────────────────
const publicDir = path.join(__dirname, '..', '..', 'public');
app.use(express.static(publicDir));
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api') || req.path.startsWith('/socket.io')) return next();
  res.sendFile(path.join(publicDir, 'index.html'));
});

// ─── Incoming message handler ─────────────────────────────────────────────────
async function handleIncomingMessage({ number, name, body, msgId }) {
  let { data: contact } = await supabase.from('contacts').select('*').eq('number', number).maybeSingle();

  if (!contact) {
    const { data: created } = await supabase.from('contacts')
      .insert({ number, name: name || number, resolved_name: name })
      .select().single();
    contact = created;
    io.emit('contact_created', contact);
  } else if (name && name !== number && !contact.resolved_name) {
    const { data: updated } = await supabase.from('contacts')
      .update({ resolved_name: name, name: contact.name || name })
      .eq('id', contact.id).select().single();
    contact = updated || contact;
    io.emit('contact_updated', contact);
  }

  let { data: conv } = await supabase.from('conversations').select('*').eq('contact_id', contact.id).maybeSingle();
  if (!conv) {
    const { data: created } = await supabase.from('conversations').insert({
      contact_id: contact.id, status: 'pending',
      last_message_at: new Date().toISOString(),
      last_message_preview: body, unread_count: 1
    }).select().single();
    conv = created;
  } else {
    const { data: updated } = await supabase.from('conversations').update({
      status: 'pending',
      last_message_at: new Date().toISOString(),
      last_message_preview: body,
      unread_count: (conv.unread_count || 0) + 1
    }).eq('id', conv.id).select().single();
    conv = updated;
  }

  const { data: msg } = await supabase.from('messages').insert({
    conversation_id: conv.id, contact_id: contact.id,
    direction: 'incoming', body, whatsapp_msg_id: msgId
  }).select().single();

  // Personal contacts — silent, no AI
  if (contact.category === 'personal') {
    log.info({ name: contact.name }, 'Personal — silent');
    io.emit('conversation_updated', conv);
    return;
  }

  // Get conversation history for context
  const { data: prevMsgs } = await supabase.from('messages')
    .select('body,direction')
    .eq('conversation_id', conv.id)
    .order('timestamp', { ascending: false })
    .limit(8);

  // Generate 3 reply options with full context
  log.info({ from: contact.name, msg: body.slice(0, 50) }, 'Generating reply options');
  const options = await generateReplyOptions(contact, body, prevMsgs || []);

  const { data: aiReply } = await supabase.from('ai_replies').insert({
    conversation_id: conv.id,
    message_id: msg.id,
    suggested_reply: options[0],
    status: 'pending'
  }).select().single();

  io.emit('new_message', {
    contact, conversation: conv, message: msg,
    aiReply: { ...aiReply, options }
  });
  log.info({ from: contact.name }, 'new_message emitted with options');
}

// ─── Outgoing message handler (MD replied from phone directly) ────────────────
async function handleOutgoingMessage({ number, body, msgId }) {
  // Skip if this looks like our own device ID (Baileys sometimes fires fromMe for status/device messages)
  // Own numbers appear as <number>:<deviceId> — we skip device suffix numbers
  if (number.includes(':')) { log.info({ number }, 'Skipping device suffix message'); return; }
  // Skip very short messages that are system artifacts
  if (!body || body === '[non-text message]') return;
  const { data: contact } = await supabase.from('contacts').select('*').eq('number', number).maybeSingle();
  if (!contact) return;
  const { data: conv } = await supabase.from('conversations').select('*').eq('contact_id', contact.id).maybeSingle();
  if (!conv) return;

  // Save to thread as outgoing
  await supabase.from('messages').insert({
    conversation_id: conv.id, contact_id: contact.id,
    direction: 'outgoing', body, whatsapp_msg_id: msgId
  });

  // Mark acknowledged
  await supabase.from('conversations').update({
    status: 'done', unread_count: 0,
    last_message_preview: `You: ${body.slice(0, 80)}`,
    last_message_at: new Date().toISOString()
  }).eq('id', conv.id);

  // Dismiss pending AI replies — MD already replied
  await supabase.from('ai_replies').update({ status: 'dismissed' })
    .eq('conversation_id', conv.id).eq('status', 'pending');

  // Update last contact
  await supabase.from('contacts').update({ last_contact_at: new Date().toISOString() }).eq('id', contact.id);

  io.emit('conversation_acknowledged', { contactId: contact.id, conversationId: conv.id, body });
  log.info({ to: contact.name }, 'MD replied from phone — acknowledged');
}

// ─── Reply options for VVIP with web context ──────────────────────────────────
app.post('/api/contacts/:id/reply-options', async (req, res) => {
  const { data: contact } = await supabase.from('contacts').select('*').eq('id', req.params.id).single();
  if (!contact) return res.status(404).json({ error: 'not found' });
  const { context, webResults } = req.body || {};
  const { data: msgs } = await supabase.from('messages').select('body,direction')
    .eq('contact_id', req.params.id).order('timestamp', { ascending: false }).limit(6);
  const enriched = { ...contact, bio: [contact.bio, context, (webResults || []).map(r => r.title + ': ' + r.description).join(' | ')].filter(Boolean).join(' | ') };
  const lastIncoming = (msgs || []).find(m => m.direction === 'incoming');
  const options = await generateReplyOptions(enriched, lastIncoming?.body || 'Following up', msgs || []);
  res.json({ options });
});

// ─── Socket.IO ────────────────────────────────────────────────────────────────
io.on('connection', socket => {
  socket.emit('status', { whatsapp: getConnectionState(), qr: getQRDataUrl() });
});

// ─── Boot ─────────────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 3001;
server.listen(PORT, () => log.info(`▶ Server on :${PORT}`));
cleanupOldMessages();

startWhatsApp({
  onMessage: handleIncomingMessage,
  onOutgoingMessage: handleOutgoingMessage,
  onStatusChange: state => io.emit('status', { whatsapp: state, qr: getQRDataUrl() }),
  onSyncReady: () => syncAllChats({ supabase, io, log }),
  log
}).catch(err => log.error({ err: err.message }, 'WhatsApp failed'));
