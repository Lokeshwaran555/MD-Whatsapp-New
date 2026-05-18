import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { Server as SocketIO } from 'socket.io';
import pino from 'pino';
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';

import { startWhatsApp, sendMessage, getQRDataUrl, getConnectionState, syncAllChats } from './whatsapp.js';
import { supabase } from './supabase.js';
import {
  generateReply, generateReplyOptions, generateContactBrief,
  generateIntelligenceProfile, generateAnalyticsBrief,
  searchPersonApify, transcribeAudio, summarizeDocument,
  AVAILABLE_MODELS, setActiveModel, getActiveModel
} from './ai.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const log = pino({ level: process.env.LOG_LEVEL || 'info' });
const PERSONAL_PASSWORD = process.env.PERSONAL_UNLOCK_PASSWORD || 'MD2024';

const app = express();
app.use(express.json({ limit: '10mb' }));
const server = http.createServer(app);
const io = new SocketIO(server, { cors: { origin: '*' } });

const rlMap = new Map();
function rateLimit(key, ms = 10000) {
  const now = Date.now();
  if (now - (rlMap.get(key) || 0) < ms) return false;
  rlMap.set(key, now);
  return true;
}

async function cleanupOldMessages() {
  const cutoff = new Date(Date.now() - 90 * 864e5).toISOString();
  await supabase.from('messages').delete().lt('timestamp', cutoff);
  log.info('90-day cleanup done');
}

// ─── Routes ───────────────────────────────────────────────────────────────────

app.get('/api/health', (_req, res) => res.json({ ok: true }));
app.get('/api/status', (_req, res) => res.json({ whatsapp: getConnectionState(), qr: getQRDataUrl() }));

// Model management
app.get('/api/models', (_req, res) => res.json({ models: AVAILABLE_MODELS, active: getActiveModel() }));
app.post('/api/models/select', (req, res) => {
  const { modelId } = req.body;
  if (setActiveModel(modelId)) res.json({ ok: true, active: modelId });
  else res.status(400).json({ error: 'Unknown model' });
});

// Password
app.post('/api/auth/personal', (req, res) => {
  if (req.body.password === PERSONAL_PASSWORD) res.json({ ok: true });
  else res.status(401).json({ error: 'Wrong password' });
});

app.post('/api/sync', (_req, res) => { syncAllChats({ supabase, io, log }).catch(() => {}); res.json({ ok: true }); });

// Contacts
app.get('/api/contacts', async (_req, res) => {
  const { data, error } = await supabase.from('contacts').select('*, conversations(*)').order('updated_at', { ascending: false });
  if (error) return res.status(500).json({ error: error.message });
  res.json(data || []);
});

app.get('/api/contacts/search', async (req, res) => {
  const { q } = req.query;
  if (!q) return res.json([]);
  const { data } = await supabase.from('contacts').select('*, conversations(*)')
    .or(`name.ilike.%${q}%,number.ilike.%${q}%,company.ilike.%${q}%,region.ilike.%${q}%,designation.ilike.%${q}%`).limit(20);
  res.json(data || []);
});

app.get('/api/contacts/:id/messages', async (req, res) => {
  const cutoff = new Date(Date.now() - 90 * 864e5).toISOString();
  const { data } = await supabase.from('messages').select('*')
    .eq('contact_id', req.params.id).gte('timestamp', cutoff)
    .order('timestamp', { ascending: false }).limit(100);
  res.json(data || []);
});

app.patch('/api/contacts/:id/category', async (req, res) => {
  const { category } = req.body;
  if (![null, 'personal', 'official'].includes(category)) return res.status(400).json({ error: 'invalid' });
  const { data } = await supabase.from('contacts').update({ category }).eq('id', req.params.id).select().single();
  io.emit('contact_updated', data);
  res.json(data);
});

app.patch('/api/contacts/:id', async (req, res) => {
  const allowed = ['name', 'designation', 'company', 'region', 'tag', 'bio', 'notes', 'preferred_form', 'cadence_days'];
  const updates = {};
  for (const k of allowed) if (k in req.body) updates[k] = req.body[k];
  if (!Object.keys(updates).length) return res.status(400).json({ error: 'no fields' });
  const { data } = await supabase.from('contacts').update(updates).eq('id', req.params.id).select().single();
  io.emit('contact_updated', data);
  res.json(data);
});

// AI Brief (bullet format)
app.post('/api/contacts/:id/brief', async (req, res) => {
  const { data: contact } = await supabase.from('contacts').select('*').eq('id', req.params.id).single();
  if (!contact) return res.status(404).json({ error: 'not found' });
  const { data: msgs } = await supabase.from('messages').select('body,direction,timestamp')
    .eq('contact_id', req.params.id).order('timestamp', { ascending: false }).limit(10);
  const { apifyData } = req.body || {};
  const brief = await generateContactBrief(contact, msgs || [], apifyData);
  res.json({ brief });
});

// Reply options for VVIP with context
app.post('/api/contacts/:id/reply-options', async (req, res) => {
  const { data: contact } = await supabase.from('contacts').select('*').eq('id', req.params.id).single();
  if (!contact) return res.status(404).json({ error: 'not found' });
  const { context, webResults } = req.body || {};
  const { data: msgs } = await supabase.from('messages').select('body,direction')
    .eq('contact_id', req.params.id).order('timestamp', { ascending: false }).limit(6);
  const enriched = {
    ...contact,
    bio: [contact.bio, context, (webResults || []).map(r => `${r.title}: ${r.description}`).join(' | ')].filter(Boolean).join(' | ')
  };
  const lastIncoming = (msgs || []).find(m => m.direction === 'incoming');
  const options = await generateReplyOptions(enriched, lastIncoming?.body || 'Follow up', msgs || []);
  res.json({ options });
});

// Intelligence profile (full for PDF)
app.post('/api/contacts/:id/intelligence', async (req, res) => {
  const { data: contact } = await supabase.from('contacts').select('*').eq('id', req.params.id).single();
  if (!contact) return res.status(404).json({ error: 'not found' });
  const { webResults } = req.body || {};
  const { data: msgs } = await supabase.from('messages').select('body,direction')
    .eq('contact_id', req.params.id).order('timestamp', { ascending: false }).limit(10);
  const profile = await generateIntelligenceProfile(contact, webResults || [], msgs || []);
  res.json({ profile, contact });
});

// PDF generation — matches Mounir Haidar format
app.post('/api/contacts/:id/pdf', async (req, res) => {
  const { data: contact } = await supabase.from('contacts').select('*').eq('id', req.params.id).single();
  if (!contact) return res.status(404).json({ error: 'not found' });
  const { profile, webResults } = req.body || {};

  try {
    const pdfDoc = await PDFDocument.create();
    const page = pdfDoc.addPage([595, 842]); // A4
    const { height } = page.getSize();

    const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    const regularFont = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const italicFont = await pdfDoc.embedFont(StandardFonts.HelveticaOblique);

    // Colors
    const navy = rgb(0.05, 0.1, 0.3);
    const black = rgb(0, 0, 0);
    const gray = rgb(0.4, 0.4, 0.4);
    const lightGray = rgb(0.95, 0.95, 0.95);

    let y = height - 50;
    const margin = 50;
    const contentWidth = 595 - margin * 2;

    // Header bar
    page.drawRectangle({ x: 0, y: y - 10, width: 595, height: 80, color: navy });

    // Name
    page.drawText(contact.name || 'Unknown', {
      x: margin, y: y + 28, size: 22, font: boldFont, color: rgb(1, 1, 1)
    });

    // Title
    const title = [contact.designation, contact.company].filter(Boolean).join(', ');
    if (title) {
      page.drawText(title, { x: margin, y: y + 10, size: 11, font: italicFont, color: rgb(0.8, 0.85, 1) });
    }

    // Region
    if (contact.region) {
      page.drawText(contact.region, { x: margin, y: y - 4, size: 10, font: regularFont, color: rgb(0.7, 0.75, 0.9) });
    }

    y -= 30;

    // SNAPSHOT section
    y -= 20;
    page.drawText('SNAPSHOT', { x: margin, y, size: 10, font: boldFont, color: navy });
    page.drawLine({ start: { x: margin, y: y - 4 }, end: { x: margin + contentWidth, y: y - 4 }, thickness: 1, color: navy });
    y -= 20;

    const snapshotRows = [
      ['Current roles', [contact.designation, contact.company].filter(Boolean).join(', ') || 'N/A'],
      ['Priority tier', contact.tag || 'Normal'],
      ['Region', contact.region || 'N/A'],
      ['Preferred form', contact.preferred_form || 'N/A'],
    ];

    for (const [label, value] of snapshotRows) {
      page.drawRectangle({ x: margin, y: y - 14, width: contentWidth, height: 18, color: lightGray });
      page.drawText(label, { x: margin + 6, y: y - 10, size: 9, font: boldFont, color: black });
      // Word wrap value
      const maxChars = 65;
      const displayVal = value.length > maxChars ? value.slice(0, maxChars) + '…' : value;
      page.drawText(displayVal, { x: margin + 130, y: y - 10, size: 9, font: regularFont, color: black });
      y -= 20;
    }

    // PROFILE section
    y -= 14;
    page.drawText('PROFILE', { x: margin, y, size: 10, font: boldFont, color: navy });
    page.drawLine({ start: { x: margin, y: y - 4 }, end: { x: margin + contentWidth, y: y - 4 }, thickness: 1, color: navy });
    y -= 18;

    if (contact.bio) {
      const words = contact.bio.split(' ');
      let line = '';
      for (const word of words) {
        if ((line + word).length > 85) {
          page.drawText(line.trim(), { x: margin, y, size: 9.5, font: regularFont, color: black });
          y -= 14;
          line = word + ' ';
        } else {
          line += word + ' ';
        }
        if (y < 100) break;
      }
      if (line.trim()) { page.drawText(line.trim(), { x: margin, y, size: 9.5, font: regularFont, color: black }); y -= 14; }
    }

    // AI INTELLIGENCE BRIEF
    if (profile) {
      y -= 14;
      page.drawText('INTELLIGENCE BRIEF', { x: margin, y, size: 10, font: boldFont, color: navy });
      page.drawLine({ start: { x: margin, y: y - 4 }, end: { x: margin + contentWidth, y: y - 4 }, thickness: 1, color: navy });
      y -= 18;

      const lines = profile.split('\n').filter(l => l.trim());
      for (const line of lines) {
        if (y < 80) break;
        const isHeading = line.match(/^[A-Z\s]+:$/);
        const isBullet = line.startsWith('•') || line.startsWith('-');
        const text = line.replace(/^[•\-]\s*/, '').trim();
        const fontSize = isHeading ? 9.5 : 9;
        const font = isHeading ? boldFont : regularFont;
        const color = isHeading ? navy : black;
        const xPos = isBullet ? margin + 12 : margin;

        if (isHeading && y < height - 100) {
          y -= 6;
          page.drawText(line, { x: margin, y, size: fontSize, font, color });
          y -= 14;
        } else {
          if (isBullet) page.drawText('•', { x: margin + 2, y, size: 9, font: boldFont, color: navy });
          // Word wrap
          const words2 = text.split(' ');
          let l2 = '';
          for (const w of words2) {
            if ((l2 + w).length > 82) {
              page.drawText(l2.trim(), { x: xPos, y, size: fontSize, font, color });
              y -= 13;
              l2 = w + ' ';
              if (isBullet) page.drawText(' ', { x: margin + 2, y, size: 9, font, color });
            } else { l2 += w + ' '; }
            if (y < 80) break;
          }
          if (l2.trim()) { page.drawText(l2.trim(), { x: xPos, y, size: fontSize, font, color }); y -= 13; }
        }
      }
    }

    // Web sources
    if (webResults?.length) {
      y -= 10;
      if (y > 120) {
        page.drawText('WEB SOURCES', { x: margin, y, size: 9, font: boldFont, color: gray });
        y -= 14;
        for (const r of webResults.slice(0, 3)) {
          if (y < 80) break;
          page.drawText(`• ${(r.title || '').slice(0, 70)}`, { x: margin, y, size: 8, font: regularFont, color: gray });
          y -= 12;
        }
      }
    }

    // Footer
    page.drawRectangle({ x: 0, y: 0, width: 595, height: 28, color: navy });
    const dateStr = new Date().toLocaleDateString('en-AE', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Dubai' });
    page.drawText(`MD Console — Confidential Intelligence Brief — ${dateStr}`, {
      x: margin, y: 9, size: 7.5, font: regularFont, color: rgb(0.7, 0.75, 0.9)
    });

    const pdfBytes = await pdfDoc.save();
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${(contact.name || 'contact').replace(/\s+/g, '_')}_Intelligence_Brief.pdf"`,
      'Content-Length': pdfBytes.length
    });
    res.send(Buffer.from(pdfBytes));
  } catch (err) {
    log.error({ err: err.message }, 'PDF generation failed');
    res.status(500).json({ error: 'PDF generation failed: ' + err.message });
  }
});

// Apify person search
app.post('/api/search/person', async (req, res) => {
  const { query } = req.body;
  if (!query) return res.status(400).json({ error: 'query required' });
  const results = await searchPersonApify(query);
  res.json({ results: results || [] });
});

// Pending replies
app.get('/api/pending', async (_req, res) => {
  const { data } = await supabase.from('ai_replies')
    .select('*, conversations(*, contacts(*))')
    .in('status', ['pending', 'drafted'])
    .order('created_at', { ascending: false }).limit(100);
  const filtered = (data || []).filter(r => r.conversations?.contacts?.category !== 'personal');
  res.json(filtered);
});

app.post('/api/replies/:id/dismiss', (_req, res) => res.json({ ok: true }));

app.post('/api/replies/:id/dismiss-board', async (req, res) => {
  await supabase.from('ai_replies').update({ status: 'dismissed' }).eq('id', req.params.id);
  const { data: r } = await supabase.from('ai_replies').select('conversation_id').eq('id', req.params.id).single();
  if (r) await supabase.from('conversations').update({ status: 'done' }).eq('id', r.conversation_id);
  res.json({ ok: true });
});

app.post('/api/replies/:id/draft', async (req, res) => {
  const { draftText } = req.body;
  if (!draftText?.trim()) return res.status(400).json({ error: 'empty' });
  const { data } = await supabase.from('ai_replies')
    .update({ draft_reply: draftText.trim(), status: 'drafted' })
    .eq('id', req.params.id).select().single();
  res.json(data);
});

app.post('/api/replies/:id/send', async (req, res) => {
  const { id } = req.params;
  if (!rateLimit(`send:${id}`)) return res.status(429).json({ error: 'too fast' });
  const { approvedText } = req.body;
  const { data: reply } = await supabase.from('ai_replies')
    .select('*, conversations(*, contacts(*))').eq('id', id).single();
  if (!reply) return res.status(404).json({ error: 'not found' });
  if (reply.status === 'sent') return res.status(409).json({ error: 'already sent' });
  const contact = reply.conversations.contacts;
  if (contact.category === 'personal') return res.status(403).json({ error: 'personal contact' });
  const text = (approvedText || reply.draft_reply || reply.suggested_reply || '').trim();
  if (!text) return res.status(400).json({ error: 'empty' });
  try { await sendMessage(contact.number, text); } catch (e) { return res.status(500).json({ error: 'send failed' }); }
  await Promise.all([
    supabase.from('messages').insert({ conversation_id: reply.conversation_id, contact_id: contact.id, direction: 'outgoing', body: text }),
    supabase.from('ai_replies').update({ approved_reply: text, status: 'sent' }).eq('id', id),
    supabase.from('conversations').update({ status: 'done', unread_count: 0, last_message_preview: `You: ${text.slice(0, 80)}`, last_message_at: new Date().toISOString() }).eq('id', reply.conversation_id),
    supabase.from('contacts').update({ last_contact_at: new Date().toISOString() }).eq('id', contact.id),
  ]);
  io.emit('reply_sent', { replyId: id, contactId: contact.id });
  res.json({ ok: true });
});

app.post('/api/replies/:id/regenerate', async (req, res) => {
  const { data: reply } = await supabase.from('ai_replies')
    .select('*, conversations(*, contacts(*))').eq('id', req.params.id).single();
  if (!reply) return res.status(404).json({ error: 'not found' });
  const { data: msg } = await supabase.from('messages').select('body').eq('id', reply.message_id).single();
  const { data: prevMsgs } = await supabase.from('messages').select('body,direction')
    .eq('conversation_id', reply.conversation_id).order('timestamp', { ascending: false }).limit(6);
  const options = await generateReplyOptions(reply.conversations.contacts, msg?.body || '', prevMsgs || []);
  await supabase.from('ai_replies').update({ suggested_reply: options[0] }).eq('id', reply.id);
  res.json({ options });
});

// ─── Analytics ────────────────────────────────────────────────────────────────
app.get('/api/analytics', async (req, res) => {
  const { period = '7d' } = req.query;
  const periodMs = { '24h': 864e5, '3d': 3 * 864e5, '7d': 7 * 864e5, 'all': 90 * 864e5 }[period] || 7 * 864e5;
  const since = new Date(Date.now() - periodMs).toISOString();

  const [
    { data: messages },
    { data: contacts },
    { data: conversations },
    { data: pending }
  ] = await Promise.all([
    supabase.from('messages').select('*').gte('timestamp', since),
    supabase.from('contacts').select('*'),
    supabase.from('conversations').select('*'),
    supabase.from('ai_replies').select('*, conversations(contact_id)').eq('status', 'pending'),
  ]);

  const msgs = messages || [];
  const incoming = msgs.filter(m => m.direction === 'incoming');
  const outgoing = msgs.filter(m => m.direction === 'outgoing');
  const responseRate = incoming.length > 0 ? Math.round((outgoing.length / incoming.length) * 100) : 0;

  // Contact activity
  const contactActivity = {};
  for (const m of msgs) {
    if (!m.contact_id) continue;
    if (!contactActivity[m.contact_id]) contactActivity[m.contact_id] = { in: 0, out: 0 };
    if (m.direction === 'incoming') contactActivity[m.contact_id].in++;
    else contactActivity[m.contact_id].out++;
  }

  // Top contacts
  const allContacts = contacts || [];
  const topContacts = Object.entries(contactActivity)
    .map(([id, counts]) => ({
      contact: allContacts.find(c => c.id === id),
      ...counts,
      total: counts.in + counts.out
    }))
    .filter(x => x.contact)
    .sort((a, b) => b.total - a.total)
    .slice(0, 8);

  // Hourly distribution
  const hourly = Array(24).fill(0);
  for (const m of incoming) {
    const h = new Date(m.timestamp).getHours();
    hourly[h]++;
  }

  // Unacknowledged contacts
  const unackContacts = (pending || [])
    .map(r => allContacts.find(c => c.id === r.conversations?.contact_id))
    .filter(Boolean)
    .filter((c, i, arr) => arr.findIndex(x => x.id === c.id) === i);

  // Category breakdown
  const official = allContacts.filter(c => c.category === 'official').length;
  const personal = allContacts.filter(c => c.category === 'personal').length;
  const uncat = allContacts.filter(c => !c.category).length;
  const vvip = allContacts.filter(c => c.tag === 'VVIP').length;
  const important = allContacts.filter(c => c.tag === 'Important').length;

  res.json({
    period,
    totalReceived: incoming.length,
    totalSent: outgoing.length,
    responseRate,
    unacknowledged: (pending || []).length,
    unackContacts: unackContacts.slice(0, 5),
    totalContacts: allContacts.length,
    official, personal, uncat, vvip, important,
    topContacts,
    hourlyDistribution: hourly,
    activeConversations: (conversations || []).filter(c => c.status === 'pending').length,
    doneConversations: (conversations || []).filter(c => c.status === 'done').length,
  });
});

// Analytics AI brief
app.post('/api/analytics/brief', async (req, res) => {
  const { stats } = req.body;
  const brief = await generateAnalyticsBrief(stats);
  res.json({ brief });
});

// ─── Static frontend ──────────────────────────────────────────────────────────
const publicDir = path.join(__dirname, '..', '..', 'public');
app.use(express.static(publicDir));
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api') || req.path.startsWith('/socket.io')) return next();
  res.sendFile(path.join(publicDir, 'index.html'));
});

// ─── Incoming message handler ─────────────────────────────────────────────────
async function handleIncomingMessage({ number, name, body, msgId, mediaType, mediaBuffer }) {
  let { data: contact } = await supabase.from('contacts').select('*').eq('number', number).maybeSingle();
  if (!contact) {
    const { data: c } = await supabase.from('contacts').insert({ number, name: name || number, resolved_name: name }).select().single();
    contact = c;
    io.emit('contact_created', contact);
  } else if (name && name !== number && !contact.resolved_name) {
    const { data: u } = await supabase.from('contacts').update({ resolved_name: name, name: contact.name || name }).eq('id', contact.id).select().single();
    contact = u || contact;
    io.emit('contact_updated', contact);
  }

  // Handle audio — transcribe
  let displayBody = body;
  if (mediaType === 'audio' && mediaBuffer) {
    try {
      const transcript = await transcribeAudio(mediaBuffer);
      displayBody = transcript ? `🎤 ${transcript}` : '🎤 [Voice message]';
    } catch { displayBody = '🎤 [Voice message]'; }
  }

  // Handle document — extract and summarize
  if (mediaType === 'document' && mediaBuffer) {
    try {
      // Extract text from PDF using basic approach
      const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.js');
      const pdf = await getDocument({ data: mediaBuffer }).promise;
      let text = '';
      for (let i = 1; i <= Math.min(pdf.numPages, 5); i++) {
        const page = await pdf.getPage(i);
        const content = await page.getTextContent();
        text += content.items.map(item => item.str).join(' ') + '\n';
      }
      const summary = await summarizeDocument(text, body.replace('[Document: ', '').replace(']', ''));
      displayBody = summary || displayBody;
    } catch (e) {
      log.warn('Doc parse failed:', e.message);
      displayBody = body;
    }
  }

  let { data: conv } = await supabase.from('conversations').select('*').eq('contact_id', contact.id).maybeSingle();
  if (!conv) {
    const { data: c } = await supabase.from('conversations').insert({
      contact_id: contact.id, status: 'pending',
      last_message_at: new Date().toISOString(), last_message_preview: displayBody, unread_count: 1
    }).select().single();
    conv = c;
  } else {
    const { data: u } = await supabase.from('conversations').update({
      status: 'pending', last_message_at: new Date().toISOString(),
      last_message_preview: displayBody, unread_count: (conv.unread_count || 0) + 1
    }).eq('id', conv.id).select().single();
    conv = u;
  }

  // Check for duplicate
  const { data: dup } = await supabase.from('messages').select('id').eq('whatsapp_msg_id', msgId).maybeSingle();
  if (dup) { log.info({ msgId }, 'Duplicate skipped'); return; }

  const { data: msg } = await supabase.from('messages').insert({
    conversation_id: conv.id, contact_id: contact.id,
    direction: 'incoming', body: displayBody, whatsapp_msg_id: msgId
  }).select().single();

  if (contact.category === 'personal') {
    io.emit('conversation_updated', conv);
    return;
  }

  const { data: prevMsgs } = await supabase.from('messages').select('body,direction')
    .eq('conversation_id', conv.id).order('timestamp', { ascending: false }).limit(8);

  const options = await generateReplyOptions(contact, displayBody, prevMsgs || []);
  const { data: aiReply } = await supabase.from('ai_replies').insert({
    conversation_id: conv.id, message_id: msg.id, suggested_reply: options[0], status: 'pending'
  }).select().single();

  io.emit('new_message', { contact, conversation: conv, message: msg, aiReply: { ...aiReply, options } });
  log.info({ from: contact.name }, 'new_message emitted');
}

// ─── Outgoing message handler ─────────────────────────────────────────────────
async function handleOutgoingMessage({ number, body, msgId }) {
  if (number.includes(':')) return;
  if (!body || body === '[sent]') return;
  const { data: contact } = await supabase.from('contacts').select('*').eq('number', number).maybeSingle();
  if (!contact) return;
  const { data: conv } = await supabase.from('conversations').select('*').eq('contact_id', contact.id).maybeSingle();
  if (!conv) return;
  const { data: dup } = await supabase.from('messages').select('id').eq('whatsapp_msg_id', msgId).maybeSingle();
  if (dup) return;
  await supabase.from('messages').insert({ conversation_id: conv.id, contact_id: contact.id, direction: 'outgoing', body, whatsapp_msg_id: msgId });
  await supabase.from('conversations').update({ status: 'done', unread_count: 0, last_message_preview: `You: ${body.slice(0, 80)}`, last_message_at: new Date().toISOString() }).eq('id', conv.id);
  await supabase.from('ai_replies').update({ status: 'dismissed' }).eq('conversation_id', conv.id).eq('status', 'pending');
  await supabase.from('contacts').update({ last_contact_at: new Date().toISOString() }).eq('id', contact.id);
  io.emit('conversation_acknowledged', { contactId: contact.id, conversationId: conv.id, body });
  log.info({ to: contact.name }, 'MD replied from phone — acknowledged');
}

// ─── Socket.IO ────────────────────────────────────────────────────────────────
io.on('connection', socket => socket.emit('status', { whatsapp: getConnectionState(), qr: getQRDataUrl() }));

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
