import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { Server as SocketIO } from 'socket.io';
import pino from 'pino';

import { startWhatsApp, sendMessage, getQRDataUrl, getConnectionState } from './whatsapp.js';
import { supabase } from './supabase.js';
import { generateReply } from './ai.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const log = pino({ level: process.env.LOG_LEVEL || 'info' });

const app = express();
app.use(express.json());

const server = http.createServer(app);
const io = new SocketIO(server, { cors: { origin: '*' } });

// ─── Simple per-route rate limiter ──────────────────────────────────────────
// Prevents accidental or malicious repeated sends.
const rateLimitMap = new Map();
function rateLimit(key, windowMs = 10_000) {
  const now = Date.now();
  const last = rateLimitMap.get(key) || 0;
  if (now - last < windowMs) return false; // blocked
  rateLimitMap.set(key, now);
  return true; // allowed
}

// ─── API routes ──────────────────────────────────────────────────────────────

app.get('/api/health', (_req, res) => res.json({ ok: true }));

app.get('/api/status', (_req, res) => {
  res.json({
    whatsapp: getConnectionState(),
    qr: getQRDataUrl()
  });
});

app.patch('/api/contacts/:id/category', async (req, res) => {
  const { id } = req.params;
  const { category } = req.body;
  if (![null, 'personal', 'official'].includes(category)) {
    return res.status(400).json({ error: 'invalid category' });
  }
  const { data, error } = await supabase
    .from('contacts').update({ category }).eq('id', id).select().single();
  if (error) return res.status(500).json({ error: error.message });
  io.emit('contact_updated', data);
  res.json(data);
});

app.patch('/api/contacts/:id', async (req, res) => {
  const { id } = req.params;
  const allowed = ['name', 'designation', 'company', 'tag', 'bio', 'notes'];
  const updates = {};
  for (const k of allowed) if (k in req.body) updates[k] = req.body[k];
  if (Object.keys(updates).length === 0) {
    return res.status(400).json({ error: 'no valid fields to update' });
  }
  const { data, error } = await supabase
    .from('contacts').update(updates).eq('id', id).select().single();
  if (error) return res.status(500).json({ error: error.message });
  io.emit('contact_updated', data);
  res.json(data);
});

// FIX: dismiss endpoint — marks reply as dismissed in DB so it's not lost
app.post('/api/replies/:id/dismiss', async (req, res) => {
  const { id } = req.params;
  const { error } = await supabase
    .from('ai_replies')
    .update({ status: 'dismissed' })
    .eq('id', id);
  if (error) return res.status(500).json({ error: error.message });
  res.json({ ok: true });
});

app.post('/api/replies/:id/send', async (req, res) => {
  const { id } = req.params;

  // FIX: rate limit — one send per reply per 10 seconds
  if (!rateLimit(`send:${id}`)) {
    return res.status(429).json({ error: 'too many requests, slow down' });
  }

  const { approvedText } = req.body;

  const { data: reply, error: e1 } = await supabase
    .from('ai_replies')
    .select('*, conversations(*, contacts(*))')
    .eq('id', id).single();
  if (e1 || !reply) return res.status(404).json({ error: 'reply not found' });

  // Prevent double-send
  if (reply.status === 'sent') {
    return res.status(409).json({ error: 'already sent' });
  }

  const contact = reply.conversations.contacts;
  if (contact.category === 'personal') {
    return res.status(403).json({ error: 'cannot send to personal contact' });
  }

  const finalText = (approvedText || reply.suggested_reply || '').trim();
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
    status: 'done', unread_count: 0
  }).eq('id', reply.conversation_id);

  res.json({ ok: true });
});

// FIX: regenerate — fetch message body via separate query (the join was broken)
app.post('/api/replies/:id/regenerate', async (req, res) => {
  const { id } = req.params;

  const { data: reply, error: e1 } = await supabase
    .from('ai_replies')
    .select('*, conversations(*, contacts(*))')
    .eq('id', id).single();
  if (e1 || !reply) return res.status(404).json({ error: 'not found' });

  // FIX: fetch message separately using message_id
  const { data: msg } = await supabase
    .from('messages')
    .select('body')
    .eq('id', reply.message_id)
    .single();

  const contact = reply.conversations.contacts;
  const messageBody = msg?.body || '';
  const newSuggestion = await generateReply(contact, messageBody);

  await supabase.from('ai_replies')
    .update({ suggested_reply: newSuggestion }).eq('id', id);

  res.json({ suggested_reply: newSuggestion });
});

// ─── Static frontend ─────────────────────────────────────────────────────────
const publicDir = path.join(__dirname, '..', '..', 'public');
app.use(express.static(publicDir));

app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api') || req.path.startsWith('/socket.io')) return next();
  res.sendFile(path.join(publicDir, 'index.html'));
});

// ─── WhatsApp incoming handler ────────────────────────────────────────────────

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
  }

  // Upsert conversation (one thread per contact)
  let { data: conv } = await supabase
    .from('conversations').select('*').eq('contact_id', contact.id).maybeSingle();
  if (!conv) {
    const { data: created } = await supabase
      .from('conversations')
      .insert({
        contact_id: contact.id, status: 'pending',
        last_message_at: new Date().toISOString(), unread_count: 1
      }).select().single();
    conv = created;
  } else {
    const { data: updated } = await supabase.from('conversations').update({
      status: 'pending',
      last_message_at: new Date().toISOString(),
      unread_count: (conv.unread_count || 0) + 1
    }).eq('id', conv.id).select().single();
    conv = updated;
  }

  // Insert the message
  const { data: msg } = await supabase.from('messages').insert({
    conversation_id: conv.id,
    contact_id: contact.id,
    direction: 'incoming',
    body,
    whatsapp_msg_id: msgId
  }).select().single();

  // Personal contacts — silent log only, no AI, no popup
  if (contact.category === 'personal') {
    log.info({ contact: contact.name }, 'Personal contact — silent log only');
    return;
  }

  const suggestion = await generateReply(contact, body);
  const { data: aiReply } = await supabase.from('ai_replies').insert({
    conversation_id: conv.id,
    message_id: msg.id,
    suggested_reply: suggestion,
    status: 'pending'
  }).select().single();

  io.emit('new_message', { contact, message: msg, aiReply });
  log.info({ from: contact.name }, 'Emitted new_message');
}

// ─── Socket.IO handshake ──────────────────────────────────────────────────────
io.on('connection', (socket) => {
  socket.emit('status', {
    whatsapp: getConnectionState(),
    qr: getQRDataUrl()
  });
});

// ─── Boot ─────────────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 3001;
server.listen(PORT, () => log.info(`▶ Server on :${PORT}`));

startWhatsApp({
  onMessage: handleIncomingMessage,
  onStatusChange: (state) => {
    io.emit('status', { whatsapp: state, qr: getQRDataUrl() });
  },
  log
}).catch(err => log.error({ err: err.message }, 'WhatsApp failed to start'));
