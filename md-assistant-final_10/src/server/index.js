import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { Server as SocketIO } from 'socket.io';
import pino from 'pino';
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, AlignmentType, BorderStyle, WidthType, ShadingType, LevelFormat, HeadingLevel } from 'docx';

import { startWhatsApp, sendMessage, getQRDataUrl, getConnectionState, syncAllChats } from './whatsapp.js';
import { supabase } from './supabase.js';
import {
  generateReply, generateReplyOptions, generateContactBrief,
  generateIntelligenceProfile, generateAnalyticsBrief,
  searchPersonApify, transcribeAudio, transcribeWithWhisper, summarizeDocument,
  detectAndTranslate, translateReply, analyzeWebLinks,
  generateLiveSummary, generateChatSummary,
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
  try {
    const cutoff = new Date(Date.now() - 90 * 864e5).toISOString();
    await supabase.from('messages').delete().lt('timestamp', cutoff);
    log.info('90-day cleanup done');
  } catch (e) { log.warn('Cleanup error:', e.message); }
}

// ─── Routes ───────────────────────────────────────────────────────────────────
app.get('/api/health', (_req, res) => res.json({ ok: true }));
app.get('/api/status', (_req, res) => res.json({ whatsapp: getConnectionState(), qr: getQRDataUrl() }));
app.get('/api/models', (_req, res) => res.json({ models: AVAILABLE_MODELS, active: getActiveModel() }));
app.post('/api/models/select', (req, res) => {
  if (setActiveModel(req.body.modelId)) res.json({ ok: true, active: req.body.modelId });
  else res.status(400).json({ error: 'Unknown model' });
});
app.post('/api/auth/personal', (req, res) => {
  if (req.body.password === PERSONAL_PASSWORD) res.json({ ok: true });
  else res.status(401).json({ error: 'Wrong password' });
});
app.post('/api/sync', (_req, res) => { syncAllChats({ supabase, io, log }).catch(() => {}); res.json({ ok: true }); });

// Contacts
app.get('/api/contacts', async (_req, res) => {
  const { data } = await supabase.from('contacts').select('*, conversations(*)').order('updated_at', { ascending: false });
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
  const { data } = await supabase.from('messages').select('*').eq('contact_id', req.params.id)
    .gte('timestamp', cutoff).order('timestamp', { ascending: false }).limit(100);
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
app.post('/api/contacts/:id/brief', async (req, res) => {
  const { data: contact } = await supabase.from('contacts').select('*').eq('id', req.params.id).single();
  if (!contact) return res.status(404).json({ error: 'not found' });
  const { data: msgs } = await supabase.from('messages').select('body,direction').eq('contact_id', req.params.id).order('timestamp', { ascending: false }).limit(10);
  const { apifyData } = req.body || {};
  const brief = await generateContactBrief(contact, msgs || [], apifyData);
  res.json({ brief });
});
app.post('/api/contacts/:id/reply-options', async (req, res) => {
  const { data: contact } = await supabase.from('contacts').select('*').eq('id', req.params.id).single();
  if (!contact) return res.status(404).json({ error: 'not found' });
  const { context, webResults } = req.body || {};
  const { data: msgs } = await supabase.from('messages').select('body,direction').eq('contact_id', req.params.id).order('timestamp', { ascending: false }).limit(6);
  const enriched = { ...contact, bio: [contact.bio, context, (webResults || []).map(r => `${r.title}: ${r.description}`).join(' | ')].filter(Boolean).join(' | ') };
  const lastIncoming = (msgs || []).find(m => m.direction === 'incoming');
  const options = await generateReplyOptions(enriched, lastIncoming?.body || 'Follow up', msgs || []);
  res.json({ options });
});
app.post('/api/contacts/:id/intelligence', async (req, res) => {
  const { data: contact } = await supabase.from('contacts').select('*').eq('id', req.params.id).single();
  if (!contact) return res.status(404).json({ error: 'not found' });
  const { webResults } = req.body || {};
  const { data: msgs } = await supabase.from('messages').select('body,direction').eq('contact_id', req.params.id).order('timestamp', { ascending: false }).limit(10);
  const profile = await generateIntelligenceProfile(contact, webResults || [], msgs || []);

  // Save profile to contact bio
  await supabase.from('contacts').update({ bio: profile }).eq('id', contact.id);
  io.emit('contact_updated', { ...contact, bio: profile });

  res.json({ profile, contact: { ...contact, bio: profile } });
});

// PDF generation matching Mounir Haidar format
app.post('/api/contacts/:id/pdf', async (req, res) => {
  const { data: contact } = await supabase.from('contacts').select('*').eq('id', req.params.id).single();
  if (!contact) return res.status(404).json({ error: 'not found' });
  const { profile, webResults } = req.body || {};

  try {
    const pdfDoc = await PDFDocument.create();
    const page = pdfDoc.addPage([595, 842]);
    const { height } = page.getSize();
    const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    const regularFont = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const italicFont = await pdfDoc.embedFont(StandardFonts.HelveticaOblique);
    const navy = rgb(0.04, 0.09, 0.16);
    const black = rgb(0, 0, 0);
    const gray = rgb(0.45, 0.45, 0.45);
    const lightGray = rgb(0.95, 0.96, 0.98);
    let y = height - 50;
    const margin = 50;
    const contentWidth = 495;

    // Header
    page.drawRectangle({ x: 0, y: y - 10, width: 595, height: 80, color: navy });
    page.drawText(contact.name || 'Unknown', { x: margin, y: y + 28, size: 22, font: boldFont, color: rgb(1, 1, 1) });
    const title = [contact.designation, contact.company].filter(Boolean).join(', ');
    if (title) page.drawText(title, { x: margin, y: y + 10, size: 11, font: italicFont, color: rgb(0.75, 0.82, 1) });
    if (contact.region) page.drawText(contact.region, { x: margin, y: y - 4, size: 10, font: regularFont, color: rgb(0.65, 0.72, 0.9) });
    y -= 30;

    const drawSection = (title) => {
      y -= 16;
      page.drawText(title, { x: margin, y, size: 10, font: boldFont, color: navy });
      page.drawLine({ start: { x: margin, y: y - 4 }, end: { x: margin + contentWidth, y: y - 4 }, thickness: 0.8, color: navy });
      y -= 16;
    };

    const drawWrappedText = (text, x, maxChars, size, font, color) => {
      const words = (text || '').split(' ');
      let line = '';
      for (const word of words) {
        if ((line + word).length > maxChars) {
          if (y < 80) return;
          page.drawText(line.trim(), { x, y, size, font, color });
          y -= size + 4;
          line = word + ' ';
        } else line += word + ' ';
      }
      if (line.trim() && y > 80) { page.drawText(line.trim(), { x, y, size, font, color }); y -= size + 4; }
    };

    // SNAPSHOT
    drawSection('SNAPSHOT');
    const snapshotRows = [
      ['Current roles', [contact.designation, contact.company].filter(Boolean).join(', ') || 'N/A'],
      ['Priority tier', contact.tag || 'Normal'],
      ['Region', contact.region || 'N/A'],
      ['Contact number', contact.number || 'N/A'],
    ];
    for (const [label, value] of snapshotRows) {
      page.drawRectangle({ x: margin, y: y - 14, width: contentWidth, height: 18, color: lightGray });
      page.drawText(label, { x: margin + 6, y: y - 10, size: 9, font: boldFont, color: black });
      page.drawText(value.slice(0, 68), { x: margin + 140, y: y - 10, size: 9, font: regularFont, color: black });
      y -= 20;
    }

    // PROFILE from saved bio/profile
    if (profile || contact.bio) {
      drawSection('INTELLIGENCE PROFILE');
      const content = profile || contact.bio || '';
      const lines = content.split('\n').filter(l => l.trim());
      for (const line of lines) {
        if (y < 80) break;
        const isHeading = line.match(/^[A-Z\s]+:$/) && line.length < 35;
        const isBullet = line.startsWith('•') || line.startsWith('-');
        const text = line.replace(/^[•\-]\s*/, '').trim();
        if (isHeading) {
          y -= 4;
          page.drawText(line, { x: margin, y, size: 9.5, font: boldFont, color: navy });
          y -= 14;
        } else if (isBullet) {
          page.drawText('•', { x: margin + 2, y, size: 9, font: boldFont, color: navy });
          drawWrappedText(text, margin + 14, 80, 9, regularFont, black);
        } else {
          drawWrappedText(line, margin, 88, 9.5, regularFont, black);
        }
      }
    }

    // Web sources
    if (webResults?.length && y > 100) {
      y -= 10;
      page.drawText('WEB SOURCES', { x: margin, y, size: 9, font: boldFont, color: gray });
      y -= 14;
      for (const r of webResults.slice(0, 3)) {
        if (y < 80) break;
        page.drawText(`• ${(r.title || '').slice(0, 72)}`, { x: margin, y, size: 8, font: regularFont, color: gray });
        y -= 12;
      }
    }

    // Footer
    page.drawRectangle({ x: 0, y: 0, width: 595, height: 26, color: navy });
    const dateStr = new Date().toLocaleDateString('en-AE', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Dubai' });
    page.drawText(`MD Console — Confidential Intelligence Brief — ${dateStr}`, { x: margin, y: 8, size: 7, font: regularFont, color: rgb(0.65, 0.72, 0.9) });

    const pdfBytes = await pdfDoc.save();
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${(contact.name || 'contact').replace(/\s+/g, '_')}_Intelligence_Brief.pdf"`, 'Content-Length': pdfBytes.length });
    res.send(Buffer.from(pdfBytes));
  } catch (err) {
    log.error({ err: err.message }, 'PDF failed');
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/search/analyze', async (req, res) => {
  const { webResults } = req.body;
  if (!webResults?.length) return res.status(400).json({ error: 'no results' });
  const summary = await analyzeWebLinks(webResults);
  res.json({ summary: summary || 'No summary available.' });
});

app.post('/api/search/person', async (req, res) => {
  const { query } = req.body;
  if (!query) return res.status(400).json({ error: 'query required' });
  const results = await searchPersonApify(query);
  res.json({ results: results || [] });
});

// Pending replies
app.get('/api/pending', async (_req, res) => {
  const { data } = await supabase.from('ai_replies').select('*, conversations(*, contacts(*))')
    .in('status', ['pending', 'drafted']).order('created_at', { ascending: false }).limit(100);
  res.json((data || []).filter(r => r.conversations?.contacts?.category !== 'personal'));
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
  const { data } = await supabase.from('ai_replies').update({ draft_reply: draftText.trim(), status: 'drafted' }).eq('id', req.params.id).select().single();
  res.json(data);
});
app.post('/api/replies/:id/send', async (req, res) => {
  const { id } = req.params;
  if (!rateLimit(`send:${id}`)) return res.status(429).json({ error: 'too fast' });
  const { approvedText } = req.body;
  const { data: reply } = await supabase.from('ai_replies').select('*, conversations(*, contacts(*))').eq('id', id).single();
  if (!reply) return res.status(404).json({ error: 'not found' });
  if (reply.status === 'sent') return res.status(409).json({ error: 'already sent' });
  const contact = reply.conversations.contacts;
  if (contact.category === 'personal') return res.status(403).json({ error: 'personal' });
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
  const { data: reply } = await supabase.from('ai_replies').select('*, conversations(*, contacts(*))').eq('id', req.params.id).single();
  if (!reply) return res.status(404).json({ error: 'not found' });
  const { data: msg } = await supabase.from('messages').select('body,original_language').eq('id', reply.message_id).single();
  const { data: prev } = await supabase.from('messages').select('body,direction').eq('conversation_id', reply.conversation_id).order('timestamp', { ascending: false }).limit(6);
  const options = await generateReplyOptions(reply.conversations.contacts, msg?.body || '', prev || [], msg?.original_language || 'English');
  await supabase.from('ai_replies').update({ suggested_reply: options[0] }).eq('id', reply.id);
  res.json({ options });
});

// Analytics
app.get('/api/analytics', async (req, res) => {
  const { period = '7d' } = req.query;
  const ms = { '24h': 864e5, '3d': 3 * 864e5, '7d': 7 * 864e5, 'all': 90 * 864e5 }[period] || 7 * 864e5;
  const since = new Date(Date.now() - ms).toISOString();

  const [{ data: messages }, { data: contacts }, { data: conversations }, { data: pending }] = await Promise.all([
    supabase.from('messages').select('*').gte('timestamp', since),
    supabase.from('contacts').select('*'),
    supabase.from('conversations').select('*'),
    supabase.from('ai_replies').select('*, conversations(contact_id)').eq('status', 'pending'),
  ]);

  const msgs = messages || [];
  const incoming = msgs.filter(m => m.direction === 'incoming');
  const outgoing = msgs.filter(m => m.direction === 'outgoing');
  const responseRate = incoming.length > 0 ? Math.round((outgoing.length / incoming.length) * 100) : 0;

  // Daily breakdown for chart
  const dailyData = {};
  for (let i = 6; i >= 0; i--) {
    const d = new Date(Date.now() - i * 864e5);
    const key = d.toLocaleDateString('en-AE', { month: 'short', day: 'numeric' });
    dailyData[key] = { date: key, received: 0, sent: 0 };
  }
  for (const m of msgs) {
    const key = new Date(m.timestamp).toLocaleDateString('en-AE', { month: 'short', day: 'numeric' });
    if (dailyData[key]) {
      if (m.direction === 'incoming') dailyData[key].received++;
      else dailyData[key].sent++;
    }
  }

  // Hourly
  const hourly = Array(24).fill(0).map((_, h) => ({ hour: `${h}:00`, count: 0 }));
  for (const m of incoming) hourly[new Date(m.timestamp).getHours()].count++;

  // Contact activity
  const allContacts = contacts || [];
  const contactActivity = {};
  for (const m of msgs) {
    if (!m.contact_id) continue;
    if (!contactActivity[m.contact_id]) contactActivity[m.contact_id] = { in: 0, out: 0 };
    if (m.direction === 'incoming') contactActivity[m.contact_id].in++;
    else contactActivity[m.contact_id].out++;
  }
  const topContacts = Object.entries(contactActivity)
    .map(([id, c]) => ({ contact: allContacts.find(x => x.id === id), ...c, total: c.in + c.out }))
    .filter(x => x.contact).sort((a, b) => b.total - a.total).slice(0, 8);

  const unackContacts = (pending || [])
    .map(r => allContacts.find(c => c.id === r.conversations?.contact_id))
    .filter(Boolean).filter((c, i, a) => a.findIndex(x => x.id === c.id) === i);

  const peakHour = hourly.reduce((max, h) => h.count > max.count ? h : max, hourly[0]).hour;

  // Category breakdown for pie chart
  const categoryData = [
    { name: 'Official', value: allContacts.filter(c => c.category === 'official').length, color: '#1e4fa8' },
    { name: 'Personal', value: allContacts.filter(c => c.category === 'personal').length, color: '#e11d48' },
    { name: 'Uncategorized', value: allContacts.filter(c => !c.category).length, color: '#7c3aed' },
  ].filter(d => d.value > 0);

  const tagData = [
    { name: 'VVIP', value: allContacts.filter(c => c.tag === 'VVIP').length, color: '#d4af37' },
    { name: 'Important', value: allContacts.filter(c => c.tag === 'Important').length, color: '#f97316' },
    { name: 'Normal', value: allContacts.filter(c => c.tag === 'Normal' || !c.tag).length, color: '#64748b' },
  ].filter(d => d.value > 0);

  res.json({
    period, totalReceived: incoming.length, totalSent: outgoing.length, responseRate,
    unacknowledged: (pending || []).length, unackContacts: unackContacts.slice(0, 5),
    totalContacts: allContacts.length,
    official: allContacts.filter(c => c.category === 'official').length,
    personal: allContacts.filter(c => c.category === 'personal').length,
    uncat: allContacts.filter(c => !c.category).length,
    vvip: allContacts.filter(c => c.tag === 'VVIP').length,
    important: allContacts.filter(c => c.tag === 'Important').length,
    topContacts, dailyData: Object.values(dailyData), hourlyData: hourly,
    categoryData, tagData, peakHour,
    activeConversations: (conversations || []).filter(c => c.status === 'pending').length,
    doneConversations: (conversations || []).filter(c => c.status === 'done').length,
  });
});

app.post('/api/analytics/brief', async (req, res) => {
  const brief = await generateAnalyticsBrief(req.body.stats || {});
  res.json({ brief });
});

// Summary cache - stored in memory, refreshes every 1 hour
const summaryCache = { data: null, generatedAt: null };

// Live 24h summary
app.get('/api/live/summary', async (req, res) => {
  const force = req.query.force === '1';
  const now = Date.now();
  const ONE_HOUR = 3600000;
  
  // Return cached if within 1 hour and not forced
  if (!force && summaryCache.data && summaryCache.generatedAt && (now - summaryCache.generatedAt) < ONE_HOUR) {
    return res.json({ ...summaryCache.data, cached: true, generatedAt: summaryCache.generatedAt, nextRefresh: summaryCache.generatedAt + ONE_HOUR });
  }
  const since = new Date(Date.now() - 24 * 864e5 / 24).toISOString(); // last 24h
  const { data: messages } = await supabase.from('messages')
    .select('*, contacts(name, tag, category)')
    .gte('timestamp', since)
    .order('timestamp', { ascending: false })
    .limit(200);

  const { data: pending } = await supabase.from('ai_replies')
    .select('*, conversations(*, contacts(name, tag))')
    .eq('status', 'pending');

  // Group by contact
  const byContact = {};
  for (const m of (messages || [])) {
    if (!m.contacts || m.contacts.category === 'personal') continue;
    const name = m.contacts.name || m.contact_id;
    if (!byContact[name]) byContact[name] = { name, tag: m.contacts.tag, messages: [], status: 'done' };
    byContact[name].messages.push(m);
  }

  // Mark unacknowledged
  for (const r of (pending || [])) {
    const name = r.conversations?.contacts?.name;
    if (name && byContact[name]) byContact[name].status = 'pending';
  }

  const convList = Object.values(byContact).map(c => ({
    name: c.name, tag: c.tag, status: c.status,
    lastMessage: c.messages[0]?.body?.slice(0, 80) || '',
    msgCount: c.messages.length
  }));

  const aiSummary = await generateLiveSummary(convList);
  const result = { conversations: convList, aiSummary, cached: false, generatedAt: Date.now(), nextRefresh: Date.now() + 3600000 };
  summaryCache.data = result;
  summaryCache.generatedAt = Date.now();
  res.json(result);
});

// Per-contact chat summary for live view
app.get('/api/live/contact/:id/summary', async (req, res) => {
  const { data: contact } = await supabase.from('contacts').select('*').eq('id', req.params.id).single();
  if (!contact) return res.status(404).json({ error: 'not found' });
  const since = new Date(Date.now() - 24 * 864e5).toISOString();
  const { data: msgs } = await supabase.from('messages')
    .select('body, direction, timestamp').eq('contact_id', req.params.id)
    .gte('timestamp', since).order('timestamp', { ascending: false }).limit(10);
  const summary = await generateChatSummary(contact.name, msgs || []);
  res.json({ summary: summary || 'No recent activity.' });
});



// ─── Generate intelligence profile for any person (Web Intel tab) ────────────
app.post('/api/intelligence/generate', async (req, res) => {
  const { contact, webResults } = req.body;
  if (!contact || !contact.name) return res.status(400).json({ error: 'contact required' });

  // Use existing generateIntelligenceProfile with the provided contact data
  const profile = await generateIntelligenceProfile(contact, webResults || [], []);
  res.json({ profile });
});

// ─── Web Intelligence DOCX generation ────────────────────────────────────────
app.post('/api/intelligence/docx', async (req, res) => {
  const { name, profile, webResults, searchQuery } = req.body;
  if (!name) return res.status(400).json({ error: 'name required' });

  try {
    // Parse profile sections
    const lines = (profile || '').split('\n').filter(l => l.trim());
    const sections = {};
    let currentSection = 'profile';
    let currentLines = [];

    for (const line of lines) {
      const heading = line.match(/^([A-Z][A-Z\s]+):?$/);
      if (heading && line.length < 40) {
        if (currentLines.length) sections[currentSection] = currentLines;
        currentSection = heading[1].trim().toLowerCase().replace(/\s+/g, '_');
        currentLines = [];
      } else {
        currentLines.push(line.replace(/^[•\-\*]\s*/, '').trim());
      }
    }
    if (currentLines.length) sections[currentSection] = currentLines;

    // Parse snapshot rows
    const snapshotSection = sections['snapshot'] || [];
    const snapshotRows = [];
    for (const line of snapshotSection) {
      const match = line.match(/^([^:]+):\s*(.+)$/);
      if (match) snapshotRows.push([match[1].trim(), match[2].trim()]);
    }

    const cellBorder = { style: BorderStyle.SINGLE, size: 1, color: '999999' };
    const borders = { top: cellBorder, bottom: cellBorder, left: cellBorder, right: cellBorder };

    const makeCell = (text, bold = false, bg = null) => new TableCell({
      borders,
      width: { size: 4500, type: WidthType.DXA },
      shading: bg ? { fill: bg, type: ShadingType.CLEAR } : undefined,
      margins: { top: 80, bottom: 80, left: 120, right: 120 },
      children: [new Paragraph({ children: [new TextRun({ text, bold, size: 20, font: 'Arial' })] })]
    });

    const makeBullet = (text) => new Paragraph({
      numbering: { reference: 'bullets', level: 0 },
      children: [new TextRun({ text, size: 20, font: 'Arial' })]
    });

    const makeHeading = (text) => new Paragraph({
      spacing: { before: 240, after: 120 },
      border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: '0a1628', space: 1 } },
      children: [new TextRun({ text, bold: true, size: 24, font: 'Arial', color: '0a1628' })]
    });

    const children = [];

    // Header: Name + Title
    children.push(new Paragraph({
      spacing: { after: 40 },
      children: [new TextRun({ text: name, bold: true, size: 48, font: 'Arial', color: '0a1628' })]
    }));

    // Subtitle lines from profile
    const profileLines = sections['profile'] || [];
    if (profileLines.length > 0) {
      children.push(new Paragraph({
        spacing: { after: 40 },
        children: [new TextRun({ text: profileLines[0], italics: true, size: 22, font: 'Arial', color: '444444' })]
      }));
    }

    // Photo placeholder note
    children.push(new Paragraph({
      spacing: { after: 20 },
      children: [new TextRun({ text: '[Photo: insert headshot]', size: 18, font: 'Arial', color: '999999', italics: true })]
    }));

    // Divider
    children.push(new Paragraph({
      spacing: { after: 240 },
      border: { bottom: { style: BorderStyle.SINGLE, size: 8, color: '0a1628', space: 1 } },
      children: [new TextRun({ text: '' })]
    }));

    // SNAPSHOT section
    children.push(makeHeading('SNAPSHOT:'));
    if (snapshotRows.length > 0) {
      children.push(new Table({
        width: { size: 9000, type: WidthType.DXA },
        columnWidths: [2200, 6800],
        rows: snapshotRows.map(([label, value]) => new TableRow({
          children: [
            new TableCell({
              borders, width: { size: 2200, type: WidthType.DXA },
              shading: { fill: 'F2F2F2', type: ShadingType.CLEAR },
              margins: { top: 80, bottom: 80, left: 120, right: 120 },
              children: [new Paragraph({ children: [new TextRun({ text: label, bold: true, size: 20, font: 'Arial' })] })]
            }),
            new TableCell({
              borders, width: { size: 6800, type: WidthType.DXA },
              margins: { top: 80, bottom: 80, left: 120, right: 120 },
              children: [new Paragraph({ children: [new TextRun({ text: value, size: 20, font: 'Arial' })] })]
            })
          ]
        }))
      }));
    }

    children.push(new Paragraph({ spacing: { after: 200 }, children: [new TextRun('')] }));

    // PROFILE section
    children.push(makeHeading('PROFILE:'));
    for (const line of (sections['profile'] || [])) {
      if (line.length > 20) {
        children.push(new Paragraph({
          spacing: { after: 120 },
          children: [new TextRun({ text: line, size: 20, font: 'Arial' })]
        }));
      }
    }

    // CAREER HIGHLIGHTS
    const highlights = sections['key_highlights'] || sections['career_highlights'] || sections['highlights'] || [];
    if (highlights.length) {
      children.push(new Paragraph({ spacing: { after: 200 }, children: [new TextRun('')] }));
      children.push(makeHeading('CAREER HIGHLIGHTS:'));
      highlights.forEach(h => children.push(makeBullet(h)));
    }

    // RELATIONSHIP CONTEXT
    const relCtx = sections['relationship_context'] || sections['conversation_intelligence'] || [];
    if (relCtx.length) {
      children.push(new Paragraph({ spacing: { after: 200 }, children: [new TextRun('')] }));
      children.push(makeHeading('INTELLIGENCE NOTES:'));
      relCtx.forEach(h => children.push(makeBullet(h)));
    }

    // Web sources
    if (webResults && webResults.length) {
      children.push(new Paragraph({ spacing: { after: 200 }, children: [new TextRun('')] }));
      children.push(makeHeading('WEB SOURCES:'));
      webResults.slice(0, 5).forEach(r => {
        children.push(new Paragraph({
          numbering: { reference: 'bullets', level: 0 },
          children: [
            new TextRun({ text: (r.title || ''), bold: true, size: 18, font: 'Arial' }),
            new TextRun({ text: ' — ' + (r.url || '').slice(0, 80), size: 16, font: 'Arial', color: '666666' })
          ]
        }));
      });
    }

    // Footer note
    children.push(new Paragraph({ spacing: { before: 400 }, children: [new TextRun('')] }));
    children.push(new Paragraph({
      border: { top: { style: BorderStyle.SINGLE, size: 4, color: 'CCCCCC', space: 1 } },
      spacing: { before: 120 },
      children: [new TextRun({
        text: 'MD Console — Confidential Intelligence Brief — ' + new Date().toLocaleDateString('en-AE', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Dubai' }),
        size: 16, font: 'Arial', color: '999999', italics: true
      })]
    }));

    const doc = new Document({
      numbering: {
        config: [{
          reference: 'bullets',
          levels: [{ level: 0, format: LevelFormat.BULLET, text: '\u2022', alignment: AlignmentType.LEFT,
            style: { paragraph: { indent: { left: 720, hanging: 360 } } } }]
        }]
      },
      sections: [{
        properties: {
          page: {
            size: { width: 12240, height: 15840 },
            margin: { top: 1440, right: 1440, bottom: 1440, left: 1440 }
          }
        },
        children
      }]
    });

    const buffer = await Packer.toBuffer(doc);
    const filename = (name.replace(/\s+/g, '_') + '_Intelligence_Brief.docx');
    res.set({
      'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'Content-Disposition': 'attachment; filename="' + filename + '"',
      'Content-Length': buffer.length
    });
    res.send(buffer);
  } catch (err) {
    log.error({ err: err.message }, 'DOCX generation failed');
    res.status(500).json({ error: err.message });
  }
});

// Static
const publicDir = path.join(__dirname, '..', '..', 'public');
app.use(express.static(publicDir));
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api') || req.path.startsWith('/socket.io')) return next();
  res.sendFile(path.join(publicDir, 'index.html'));
});

// ─── Message handlers ─────────────────────────────────────────────────────────
async function handleIncomingMessage({ number, name, body, msgId, mediaType, mediaBuffer, fileName }) {
  let { data: contact } = await supabase.from('contacts').select('*').eq('number', number).maybeSingle();
  if (!contact) {
    const { data: c } = await supabase.from('contacts').insert({ number, name: name || number, resolved_name: name }).select().single();
    contact = c; io.emit('contact_created', contact);
  } else if (name && name !== number && !contact.resolved_name) {
    const { data: u } = await supabase.from('contacts').update({ resolved_name: name, name: contact.name || name }).eq('id', contact.id).select().single();
    contact = u || contact; io.emit('contact_updated', contact);
  }

  // Detect language & translate
  let displayBody = body;
  let originalLanguage = 'English';
  let isMultilingual = false;
  let translationNote = '';

  if (mediaType === 'audio' && mediaBuffer) {
    try {
      // Try OpenAI Whisper first if key available
      let transcript = await transcribeWithWhisper(mediaBuffer);
      if (!transcript) {
        // Fallback
        transcript = await transcribeAudio(mediaBuffer);
      }
      displayBody = '🎤 ' + (transcript || '[Voice message]');
      log.info({ len: mediaBuffer.length, transcribed: !!transcript }, 'Audio processed');
    } catch (e) {
      log.warn('Audio failed:', e.message);
      displayBody = '🎤 [Voice message received]';
    }
  } else if (mediaType === 'document' && mediaBuffer) {
    const docName = fileName || 'document';
    displayBody = '📄 ' + docName;
    try {
      const pdfParse = (await import('pdf-parse/lib/pdf-parse.js')).default;
      const parsed = await pdfParse(mediaBuffer);
      const text = parsed.text || '';
      const pages = parsed.numpages || 1;
      log.info({ docName, pages, textLen: text.length }, 'PDF parsed');
      if (text.trim().length > 80) {
        const summary = await summarizeDocument(text.trim(), docName);
        displayBody = summary || ('📄 ' + docName + ' (' + pages + ' pages)');
      } else {
        displayBody = '📄 ' + docName + ' (' + pages + ' pages) — scanned/image PDF, no text extractable';
      }
    } catch (e) {
      log.warn('PDF parse failed:', e.message);
      displayBody = '📄 ' + docName + ' — document received';
    }
  } else if (body && !body.startsWith('[') && !body.startsWith('🎤') && !body.startsWith('__DOC__')) {
    // Detect language
    try {
      const langResult = await detectAndTranslate(body);
      originalLanguage = langResult.originalLanguage;
      isMultilingual = langResult.isMultilingual;
      if (isMultilingual) {
        displayBody = langResult.englishText;
        translationNote = `[Original ${originalLanguage}: ${body}]`;
      }
    } catch { /* keep original */ }
  }

  // Upsert conversation
  let { data: conv } = await supabase.from('conversations').select('*').eq('contact_id', contact.id).maybeSingle();
  if (!conv) {
    const { data: c } = await supabase.from('conversations').insert({ contact_id: contact.id, status: 'pending', last_message_at: new Date().toISOString(), last_message_preview: isMultilingual ? `[${originalLanguage}] ${displayBody.slice(0, 60)}` : displayBody, unread_count: 1 }).select().single();
    conv = c;
  } else {
    const { data: u } = await supabase.from('conversations').update({ status: 'pending', last_message_at: new Date().toISOString(), last_message_preview: isMultilingual ? `[${originalLanguage}] ${displayBody.slice(0, 60)}` : displayBody, unread_count: (conv.unread_count || 0) + 1 }).eq('id', conv.id).select().single();
    conv = u;
  }

  // Deduplicate
  const { data: dup } = await supabase.from('messages').select('id').eq('whatsapp_msg_id', msgId).maybeSingle();
  if (dup) { log.info({ msgId }, 'Duplicate skipped'); return; }

  const { data: msg } = await supabase.from('messages').insert({
    conversation_id: conv.id, contact_id: contact.id,
    direction: 'incoming',
    body: isMultilingual ? `${displayBody}${translationNote ? '\n' + translationNote : ''}` : displayBody,
    whatsapp_msg_id: msgId,
    original_language: originalLanguage
  }).select().single();

  if (contact.category === 'personal') { io.emit('conversation_updated', conv); return; }

  // Dismiss old pending replies for this conversation (keep only latest)
  await supabase.from('ai_replies')
    .update({ status: 'dismissed' })
    .eq('conversation_id', conv.id)
    .eq('status', 'pending');

  const { data: prev } = await supabase.from('messages').select('body,direction').eq('conversation_id', conv.id).order('timestamp', { ascending: false }).limit(8);
  const options = await generateReplyOptions(contact, displayBody, prev || [], originalLanguage);

  const { data: aiReply } = await supabase.from('ai_replies').insert({
    conversation_id: conv.id, message_id: msg.id, suggested_reply: options[0], status: 'pending'
  }).select().single();

  io.emit('new_message', {
    contact, conversation: conv, message: { ...msg, originalLanguage, isMultilingual },
    aiReply: { ...aiReply, options }
  });
  log.info({ from: contact.name, body: displayBody.slice(0,50) }, 'Message processed, AI reply created');
  log.info({ from: contact.name, lang: originalLanguage }, 'new_message emitted');
}

async function handleOutgoingMessage({ number, body, msgId }) {
  if (number.includes(':') || !body || body === '[sent]') return;
  if (number.length > 15) return;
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

io.on('connection', socket => socket.emit('status', { whatsapp: getConnectionState(), qr: getQRDataUrl() }));

const PORT = process.env.PORT || 3001;
server.listen(PORT, () => log.info(`▶ Server on :${PORT}`));
cleanupOldMessages();
startWhatsApp({
  onMessage: handleIncomingMessage, onOutgoingMessage: handleOutgoingMessage,
  onStatusChange: state => io.emit('status', { whatsapp: state, qr: getQRDataUrl() }),
  onSyncReady: () => syncAllChats({ supabase, io, log }), log
}).catch(err => log.error({ err: err.message }, 'WhatsApp failed'));
