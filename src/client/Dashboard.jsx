import React, { useState, useEffect, useCallback, useRef } from 'react';
import { io } from 'socket.io-client';
import { createClient } from '@supabase/supabase-js';
import {
  BarChart, Bar, LineChart, Line, PieChart, Pie, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer
} from 'recharts';

const SUPA_URL = import.meta.env.VITE_SUPABASE_URL;
const SUPA_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;
const supabase = (SUPA_URL && SUPA_KEY) ? createClient(SUPA_URL, SUPA_KEY) : null;

const C = {
  navy: '#0a1628', navyMid: '#152238', navyLight: '#1e3a5f',
  blue: '#1e4fa8', blueLight: '#2563eb', accent: '#3b82f6',
  white: '#ffffff', offWhite: '#f8fafc', border: '#e2e8f0',
  text: '#0f172a', textMid: '#475569', textLight: '#94a3b8',
  green: '#10b981', red: '#ef4444', amber: '#f59e0b', gold: '#d4af37',
};

const CSS = `
@import url('https://fonts.googleapis.com/css2?family=DM+Sans:wght@300;400;500;600;700&family=DM+Serif+Display&family=JetBrains+Mono:wght@400;500&display=swap');
*{box-sizing:border-box;margin:0;padding:0}
body{background:${C.offWhite};font-family:'DM Sans',sans-serif;color:${C.text};-webkit-font-smoothing:antialiased}
button{font-family:inherit;cursor:pointer;transition:all .15s}
textarea,input{font-family:inherit;color:${C.text}}
textarea:focus,input:focus{outline:2px solid ${C.blueLight};outline-offset:-1px;border-color:${C.blueLight}!important}
::-webkit-scrollbar{width:4px}::-webkit-scrollbar-thumb{background:#cbd5e1;border-radius:4px}
@keyframes pulse{0%,100%{opacity:1}50%{opacity:.4}}
@keyframes spin{to{transform:rotate(360deg)}}
@keyframes slideUp{from{transform:translateY(12px);opacity:0}to{transform:translateY(0);opacity:1}}
@keyframes fadeIn{from{opacity:0}to{opacity:1}}
.spin{animation:spin 1s linear infinite;display:inline-block}
`;

function fmtTime(ts) {
  if (!ts) return '—';
  const d = Date.now() - new Date(ts).getTime();
  const m = Math.floor(d / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

function mergeRow(list, payload) {
  if (payload.eventType === 'DELETE') return list.filter(x => x.id !== payload.old?.id);
  const row = payload.new;
  const idx = list.findIndex(x => x.id === row.id);
  if (idx === -1) return [row, ...list];
  const copy = [...list]; copy[idx] = row; return copy;
}

function Avatar({ name = '?', size = 36, tag }) {
  const colors = ['#0a3d62','#1e3799','#0c2461','#192a56','#2c3e50','#1a237e','#283593'];
  const bg = colors[(name || '?').charCodeAt(0) % colors.length];
  return (
    <div style={{ position: 'relative', flexShrink: 0 }}>
      <div style={{ width: size, height: size, borderRadius: '50%', background: bg, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: "'DM Serif Display',serif", fontSize: size * 0.4 }}>
        {(name || '?').charAt(0).toUpperCase()}
      </div>
      {tag === 'VVIP' && <div style={{ position: 'absolute', bottom: -2, right: -2, width: 12, height: 12, borderRadius: '50%', background: C.gold, border: '2px solid white', fontSize: 6, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>★</div>}
    </div>
  );
}

function TagChip({ tag }) {
  if (!tag) return null;
  const s = { VVIP: { bg: C.navy, color: C.gold }, Important: { bg: '#fff7ed', color: '#c2410c' }, Normal: { bg: C.offWhite, color: C.textMid } }[tag] || {};
  return <span style={{ ...s, fontSize: 9, padding: '2px 7px', borderRadius: 3, fontWeight: 600, letterSpacing: 0.8, textTransform: 'uppercase', marginLeft: 6, border: `1px solid ${tag === 'VVIP' ? C.gold : 'transparent'}` }}>{tag}</span>;
}

function Chip({ children, color = C.textMid, bg = C.offWhite, border = C.border }) {
  return <span style={{ fontSize: 9, padding: '2px 7px', borderRadius: 3, fontWeight: 600, background: bg, color, border: `1px solid ${border}`, letterSpacing: 0.4 }}>{children}</span>;
}

function Btn({ children, onClick, disabled, variant = 'secondary', style: s = {} }) {
  const base = { display: 'inline-flex', alignItems: 'center', gap: 5, padding: '8px 14px', borderRadius: 6, fontSize: 12, fontWeight: 500, border: '1px solid', cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.5 : 1, ...s };
  const v = { primary: { background: C.navy, color: '#fff', borderColor: C.navy }, secondary: { background: C.white, color: C.text, borderColor: C.border }, danger: { background: '#fef2f2', color: C.red, borderColor: '#fecaca' } }[variant] || {};
  return <button onClick={onClick} disabled={disabled} style={{ ...base, ...v }}>{children}</button>;
}

function Card({ children, style: s = {} }) {
  return <div style={{ background: C.white, border: `1px solid ${C.border}`, borderRadius: 8, ...s }}>{children}</div>;
}

function STitle({ children, style: s = {} }) {
  return <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: 1.5, textTransform: 'uppercase', color: C.navy, marginBottom: 12, ...s }}>{children}</div>;
}

const VIEWS = { BOARD: 'board', CONTACTS: 'contacts', INTELLIGENCE: 'intelligence', ANALYTICS: 'analytics', LIVE: 'live' };

export default function App() {
  const [status, setStatus] = useState({ whatsapp: 'disconnected', qr: null });
  const [socket, setSocket] = useState(null);
  useEffect(() => {
    const s = io(); setSocket(s);
    s.on('status', setStatus);
    fetch('/api/status').then(r => r.json()).then(setStatus).catch(() => {});
    return () => s.disconnect();
  }, []);
  return (
    <>
      <style>{CSS}</style>
      {status.whatsapp === 'connected' ? <Dashboard socket={socket} /> : <QRScreen status={status} />}
    </>
  );
}

function QRScreen({ status }) {
  return (
    <div style={{ minHeight: '100vh', background: C.navy, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ width: 420, background: C.white, borderRadius: 16, padding: 40, boxShadow: '0 24px 80px rgba(0,0,0,0.3)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 28 }}>
          <div style={{ width: 44, height: 44, borderRadius: 10, background: C.navy, color: C.gold, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: "'DM Serif Display',serif", fontSize: 18 }}>MD</div>
          <div><div style={{ fontFamily: "'DM Serif Display',serif", fontSize: 20, color: C.navy }}>MD Console</div><div style={{ fontSize: 10, letterSpacing: 1.5, textTransform: 'uppercase', color: C.textLight }}>WhatsApp Intelligence</div></div>
        </div>
        <div style={{ height: 1, background: C.border, marginBottom: 28 }} />
        <div style={{ fontFamily: "'DM Serif Display',serif", fontSize: 22, color: C.navy, marginBottom: 20 }}>Pair WhatsApp</div>
        {status.qr
          ? <><div style={{ background: C.offWhite, padding: 16, borderRadius: 10, display: 'flex', justifyContent: 'center', marginBottom: 16 }}><img src={status.qr} alt="QR" style={{ width: 260, height: 260 }} /></div><p style={{ fontSize: 11, color: C.textMid, lineHeight: 1.7, background: C.offWhite, padding: '12px 14px', borderRadius: 6 }}>Open WhatsApp → Settings → Linked Devices → Link a Device → Scan QR</p></>
          : <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '40px 0', gap: 14 }}><div style={{ width: 36, height: 36, borderRadius: '50%', border: `3px solid ${C.border}`, borderTopColor: C.navy, animation: 'spin .9s linear infinite' }} /><div style={{ fontSize: 12, color: C.textMid }}>Connecting…</div></div>}
        <div style={{ marginTop: 20, paddingTop: 14, borderTop: `1px solid ${C.border}`, fontSize: 10, color: C.textLight, letterSpacing: 1, textTransform: 'uppercase' }}>Status: {status.whatsapp}</div>
      </div>
    </div>
  );
}

function Dashboard({ socket }) {
  const [view, setView] = useState(VIEWS.LIVE);
  const [contacts, setContacts] = useState([]);
  const [conversations, setConversations] = useState([]);
  const [pending, setPending] = useState([]);
  const [syncing, setSyncing] = useState(false);
  const [popupQueue, setPopupQueue] = useState([]);
  const [models, setModels] = useState([]);
  const [activeModel, setActiveModelState] = useState('');
  const [showModelPicker, setShowModelPicker] = useState(false);
  const popup = popupQueue[0] || null;

  const loadPending = useCallback(async () => {
    const r = await fetch('/api/pending');
    const d = await r.json().catch(() => []);
    setPending(Array.isArray(d) ? d : []);
  }, []);

  useEffect(() => {
    fetch('/api/models').then(r => r.json()).then(d => { setModels(d.models || []); setActiveModelState(d.active || ''); }).catch(() => {});
    if (!supabase) return;
    Promise.all([
      supabase.from('contacts').select('*').order('updated_at', { ascending: false }),
      supabase.from('conversations').select('*').order('last_message_at', { ascending: false })
    ]).then(([{ data: c }, { data: cv }]) => { setContacts(c || []); setConversations(cv || []); });
    loadPending();
  }, []);

  useEffect(() => {
    if (!supabase) return;
    const ch = supabase.channel('dash')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'contacts' }, p => setContacts(prev => mergeRow(prev, p)))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'conversations' }, p => setConversations(prev => mergeRow(prev, p)))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'ai_replies' }, () => loadPending())
      .subscribe();
    return () => supabase.removeChannel(ch);
  }, [loadPending]);

  useEffect(() => {
    if (!socket) return;
const onMsg = ({ contact, conversation, message, aiReply }) => {
  if (contact.category === 'personal') return;
  setContacts(p => mergeRow(p, { eventType: 'UPDATE', new: contact }));
  setConversations(p => mergeRow(p, { eventType: 'UPDATE', new: conversation }));
  setPopupQueue(q => [...q, { contact, conversation, message, aiReply }]);
  loadPending();
      if (Notification.permission === 'granted') {
        new Notification(contact.name + (contact.tag === 'VVIP' ? ' ★' : ''), { body: message.body, tag: contact.id, icon: '/favicon.ico' });
      } else if (Notification.permission !== 'denied') {
        Notification.requestPermission().then(p => { if (p === 'granted') new Notification(contact.name, { body: message.body }); });
      }
    };
    const onSync = () => { setSyncing(false); if (supabase) Promise.all([supabase.from('contacts').select('*').order('updated_at', { ascending: false }), supabase.from('conversations').select('*').order('last_message_at', { ascending: false })]).then(([{ data: c }, { data: cv }]) => { setContacts(c || []); setConversations(cv || []); }); };
    socket.on('new_message', onMsg); socket.on('sync_complete', onSync); socket.on('reply_sent', loadPending);
    socket.on('contact_created', c => setContacts(p => p.find(x => x.id === c.id) ? p : [c, ...p]));
    socket.on('contact_updated', c => setContacts(p => mergeRow(p, { eventType: 'UPDATE', new: c })));
    socket.on('conversation_updated', cv => setConversations(p => mergeRow(p, { eventType: 'UPDATE', new: cv })));
    socket.on('conversation_acknowledged', ({ conversationId }) => { setConversations(p => p.map(c => c.id === conversationId ? { ...c, status: 'done', unread_count: 0 } : c)); loadPending(); });
    return () => { socket.off('new_message', onMsg); socket.off('sync_complete', onSync); socket.off('reply_sent', loadPending); socket.off('contact_created'); socket.off('contact_updated'); socket.off('conversation_updated'); socket.off('conversation_acknowledged'); };
  }, [socket, loadPending]);

  useEffect(() => { if ('Notification' in window) Notification.requestPermission(); }, []);

  const setCategory = useCallback(async (id, cat) => { setContacts(p => p.map(c => c.id === id ? { ...c, category: cat } : c)); await fetch(`/api/contacts/${id}/category`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ category: cat }) }); }, []);
  const updateContact = useCallback(async (id, fields) => { setContacts(p => p.map(c => c.id === id ? { ...c, ...fields } : c)); await fetch(`/api/contacts/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(fields) }); }, []);
  const selectModel = async (modelId) => { await fetch('/api/models/select', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ modelId }) }); setActiveModelState(modelId); setShowModelPicker(false); };

  const bStats = { total: pending.length, vvip: pending.filter(r => r.conversations?.contacts?.tag === 'VVIP').length, important: pending.filter(r => r.conversations?.contacts?.tag === 'Important').length, normal: pending.filter(r => r.conversations?.contacts?.tag === 'Normal').length, uncat: pending.filter(r => !r.conversations?.contacts?.category).length, drafted: pending.filter(r => r.status === 'drafted').length };
  const hStats = { pending: pending.length, uncat: contacts.filter(c => !c.category).length, official: contacts.filter(c => c.category === 'official').length, vvip: contacts.filter(c => c.tag === 'VVIP' && c.category !== 'personal').length };
  const activeModelInfo = models.find(m => m.id === activeModel);

  return (
    <div style={{ minHeight: '100vh', background: C.offWhite, display: 'flex', flexDirection: 'column' }}>
      <header style={{ background: C.navy, padding: '0 24px', display: 'flex', alignItems: 'center', gap: 10, height: 56, position: 'sticky', top: 0, zIndex: 100 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginRight: 6 }}>
          <div style={{ width: 32, height: 32, borderRadius: 7, background: C.gold, color: C.navy, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: "'DM Serif Display',serif", fontSize: 13, fontWeight: 700 }}>MD</div>
          <span style={{ fontFamily: "'DM Serif Display',serif", fontSize: 16, color: C.white }}>Console</span>
        </div>
        <div style={{ width: 1, height: 22, background: 'rgba(255,255,255,0.15)', margin: '0 2px' }} />
        {[{ id: VIEWS.LIVE, label: 'Live' }, { id: VIEWS.BOARD, label: 'Board', badge: bStats.total }, { id: VIEWS.CONTACTS, label: 'Contacts' }, { id: VIEWS.INTELLIGENCE, label: 'Intelligence' }, { id: VIEWS.WEBINTEL, label: 'Web Intel' }, { id: VIEWS.ANALYTICS, label: 'Analytics' }].map(tab => (
          <button key={tab.id} onClick={() => setView(tab.id)} style={{ position: 'relative', padding: '6px 13px', borderRadius: 6, border: 'none', fontSize: 12, fontWeight: 500, background: view === tab.id ? 'rgba(255,255,255,0.15)' : 'transparent', color: view === tab.id ? C.white : 'rgba(255,255,255,0.5)' }}>
            {tab.label}
            {tab.badge > 0 && <span style={{ position: 'absolute', top: -4, right: -4, background: C.red, color: '#fff', borderRadius: '50%', width: 16, height: 16, fontSize: 9, display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, border: '2px solid ' + C.navy }}>{tab.badge}</span>}
          </button>
        ))}
        <div style={{ flex: 1 }} />

        {/* Model picker */}
        <div style={{ position: 'relative' }}>
          <button onClick={() => setShowModelPicker(!showModelPicker)} style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '5px 11px', borderRadius: 6, border: '1px solid rgba(255,255,255,0.2)', background: 'transparent', color: activeModelInfo?.tier === 'paid' ? C.gold : '#86efac', fontSize: 11, fontWeight: 500 }}>
            ⚡ {activeModelInfo?.label || 'AI Model'} <span style={{ fontSize: 8, opacity: 0.6 }}>▾</span>
          </button>
          {showModelPicker && (
            <div style={{ position: 'absolute', top: '110%', right: 0, background: C.white, border: `1px solid ${C.border}`, borderRadius: 10, boxShadow: '0 12px 32px rgba(0,0,0,0.15)', zIndex: 200, minWidth: 300, overflow: 'hidden' }}>
              {['free', 'paid'].map(tier => (
                <div key={tier}>
                  <div style={{ padding: '7px 14px', background: C.offWhite, borderBottom: `1px solid ${C.border}`, fontSize: 9, fontWeight: 700, letterSpacing: 1.5, textTransform: 'uppercase', color: C.textLight }}>{tier === 'free' ? 'Free Models' : 'Paid (OpenRouter credits)'}</div>
                  {models.filter(m => m.tier === tier).map(m => (
                    <button key={m.id} onClick={() => selectModel(m.id)} style={{ width: '100%', textAlign: 'left', padding: '10px 14px', border: 'none', background: activeModel === m.id ? (tier === 'free' ? '#f0fdf4' : '#fffbeb') : C.white, borderLeft: activeModel === m.id ? `3px solid ${tier === 'free' ? C.green : C.gold}` : '3px solid transparent', cursor: 'pointer' }}>
                      <div style={{ fontSize: 12, fontWeight: 600, color: C.text }}>{m.label}{activeModel === m.id && ' ✓'}</div>
                      <div style={{ fontSize: 10, color: C.textLight }}>{m.note}</div>
                    </button>
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '4px 10px', background: 'rgba(16,185,129,0.15)', borderRadius: 20, border: '1px solid rgba(16,185,129,0.3)' }}>
          <span style={{ width: 6, height: 6, borderRadius: '50%', background: C.green, animation: 'pulse 2s infinite', display: 'inline-block' }} />
          <span style={{ fontSize: 11, color: '#86efac', fontWeight: 500 }}>Connected</span>
        </div>
        <button onClick={async () => { setSyncing(true); await fetch('/api/sync', { method: 'POST' }); }} style={{ padding: '5px 10px', borderRadius: 6, border: '1px solid rgba(255,255,255,0.2)', background: 'transparent', color: 'rgba(255,255,255,0.6)', fontSize: 11 }}>
          <span className={syncing ? 'spin' : ''}>↻</span>
        </button>

        {/* Header stats — WHITE text */}
        <div style={{ display: 'flex', gap: 16, borderLeft: '1px solid rgba(255,255,255,0.15)', paddingLeft: 16 }}>
          {[
            { l: 'Pending', v: hStats.pending, c: hStats.pending > 0 ? '#fca5a5' : '#86efac' },
            { l: 'Uncat.', v: hStats.uncat, c: '#c4b5fd' },
            { l: 'Official', v: hStats.official, c: '#93c5fd' },
            { l: 'VVIP', v: hStats.vvip, c: C.gold },
          ].map(({ l, v, c }) => (
            <div key={l} style={{ textAlign: 'center' }}>
              <div style={{ fontSize: 17, fontWeight: 700, color: C.white, fontFamily: "'DM Serif Display',serif" }}>{v}</div>
              <div style={{ fontSize: 8, color: 'rgba(255,255,255,0.4)', letterSpacing: 1, textTransform: 'uppercase' }}>{l}</div>
            </div>
          ))}
        </div>
      </header>

      <div style={{ flex: 1, padding: '20px 24px' }}>
        {view === VIEWS.BOARD && <BoardView pending={pending} bStats={bStats} onReload={loadPending} />}
        {view === VIEWS.CONTACTS && <ContactsView contacts={contacts} conversations={conversations} onSetCategory={setCategory} onUpdateContact={updateContact} />}
        {view === VIEWS.INTELLIGENCE && <IntelligenceView contacts={contacts} onUpdateContact={updateContact} />}
        {view === VIEWS.ANALYTICS && <AnalyticsView />}
        {view === VIEWS.WEBINTEL && <WebIntelView />}
        {view === VIEWS.LIVE && <LiveView pending={pending} bStats={bStats} onReload={loadPending} />}
      </div>

      {popup && <MsgPopup popup={popup} queue={popupQueue} onDismiss={() => setPopupQueue(q => q.slice(1))} onSent={() => { setPopupQueue(q => q.slice(1)); loadPending(); }} />}
    </div>
  );
}

// ─── BOARD ────────────────────────────────────────────────────────────────────
function BoardView({ pending, bStats, onReload }) {
  const [filter, setFilter] = useState('all');
  const filtered = pending.filter(r => {
    const c = r.conversations?.contacts;
    if (filter === 'vvip') return c?.tag === 'VVIP';
    if (filter === 'important') return c?.tag === 'Important';
    if (filter === 'normal') return c?.tag === 'Normal';
    if (filter === 'uncat') return !c?.category;
    if (filter === 'drafted') return r.status === 'drafted';
    return true;
  });

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 18, flexWrap: 'wrap' }}>
        <div><h1 style={{ fontFamily: "'DM Serif Display',serif", fontSize: 22, color: C.navy }}>Unacknowledged</h1><p style={{ fontSize: 12, color: C.textMid, marginTop: 2 }}>Messages awaiting MD response</p></div>
        <div style={{ display: 'flex', gap: 5, marginLeft: 12, flexWrap: 'wrap' }}>
          {[{ id: 'all', l: 'All', n: bStats.total, c: C.navy }, { id: 'vvip', l: '★ VVIP', n: bStats.vvip, c: '#92400e' }, { id: 'important', l: 'Important', n: bStats.important, c: '#c2410c' }, { id: 'normal', l: 'Normal', n: bStats.normal, c: C.blue }, { id: 'uncat', l: 'Uncat.', n: bStats.uncat, c: '#7c3aed' }, { id: 'drafted', l: 'Drafts', n: bStats.drafted, c: C.textMid }].map(({ id, l, n, c }) => (
            <button key={id} onClick={() => setFilter(id)} style={{ padding: '5px 12px', borderRadius: 20, border: `1px solid ${filter === id ? c : C.border}`, fontSize: 11, fontWeight: 500, background: filter === id ? c : C.white, color: filter === id ? '#fff' : C.textMid }}>
              {l} <span style={{ opacity: 0.7 }}>{n}</span>
            </button>
          ))}
        </div>
        <button onClick={onReload} style={{ marginLeft: 'auto', padding: '7px 14px', borderRadius: 6, border: `1px solid ${C.border}`, background: C.white, color: C.textMid, fontSize: 11 }}>↻</button>
      </div>
      {filtered.length === 0
        ? <Card style={{ padding: '56px 24px', textAlign: 'center' }}><div style={{ fontSize: 40, marginBottom: 10 }}>✓</div><div style={{ fontFamily: "'DM Serif Display',serif", fontSize: 20, color: C.navy }}>All clear</div></Card>
        : <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>{filtered.map(r => <BoardCard key={r.id} reply={r} onReload={onReload} />)}</div>}
    </div>
  );
}

function BoardCard({ reply, onReload }) {
  const contact = reply.conversations?.contacts;
  if (!contact) return null;
  const [text, setText] = useState(reply.draft_reply || reply.suggested_reply || '');
  const [options, setOptions] = useState(reply.options || []);
  const [selOpt, setSelOpt] = useState(0);
  const [regen, setRegen] = useState(false);
  const [sending, setSending] = useState(false);
  const isDraft = reply.status === 'drafted';
  const bc = { VVIP: C.gold, Important: '#f97316', Normal: C.blue }[contact.tag] || '#8b5cf6';

  const regenerate = async () => { setRegen(true); const res = await fetch(`/api/replies/${reply.id}/regenerate`, { method: 'POST' }); const d = await res.json().catch(() => ({})); if (d.options?.length) { setOptions(d.options); setText(d.options[0]); setSelOpt(0); } setRegen(false); };
  const send = async () => { setSending(true); const res = await fetch(`/api/replies/${reply.id}/send`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ approvedText: text }) }); if (!res.ok) { alert('Send failed'); setSending(false); return; } onReload(); };
  const saveDraft = async () => { await fetch(`/api/replies/${reply.id}/draft`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ draftText: text }) }); onReload(); };
  const dismiss = async () => { if (!window.confirm('Remove from board?')) return; await fetch(`/api/replies/${reply.id}/dismiss-board`, { method: 'POST' }); onReload(); };

  return (
    <Card style={{ borderLeft: `3px solid ${bc}`, padding: 20, animation: 'slideUp .2s' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
        <Avatar name={contact.name} size={40} tag={contact.tag} />
        <div style={{ flex: 1 }}>
          <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 4 }}>
            <span style={{ fontWeight: 600, fontSize: 15 }}>{contact.name}</span>
            <TagChip tag={contact.tag} />
            {isDraft && <Chip color="#92400e" bg="#fffbeb" border="#fde68a">DRAFT</Chip>}
            {!contact.category && <Chip color="#7c3aed" bg="#f5f3ff" border="#ddd6fe">UNCATEGORIZED</Chip>}
          </div>
          <div style={{ fontSize: 11, color: C.textLight, marginTop: 2, fontFamily: "'JetBrains Mono',monospace" }}>{[contact.designation, contact.company].filter(Boolean).join(' · ') || contact.number} · {fmtTime(reply.created_at)}</div>
        </div>
      </div>
      <div style={{ padding: '10px 14px', background: C.offWhite, borderLeft: `3px solid ${C.navy}`, borderRadius: 4, fontSize: 13, color: C.navyMid, marginBottom: 14, lineHeight: 1.6 }}>
        {(() => {
          const preview = reply.conversations?.last_message_preview || '…';
          if (preview.startsWith('📄')) {
            return preview.split('\n').map((line, i) => (
              <div key={i} style={{ display: 'flex', gap: 6, marginBottom: 2, fontStyle: i === 0 ? 'normal' : 'normal' }}>
                {i === 0 ? <span style={{ fontWeight: 600 }}>{line}</span> : <><span style={{ color: C.navy, fontWeight: 700 }}>•</span><span>{line.replace(/^[•\-]\s*/, '')}</span></>}
              </div>
            ));
          }
          return <span style={{ fontStyle: 'italic' }}>"{preview}"</span>;
        })()}
      </div>
      {options.length > 0 && (
        <div style={{ marginBottom: 12 }}>
          <div style={{ fontSize: 9, fontWeight: 700, letterSpacing: 1.5, textTransform: 'uppercase', color: C.textLight, marginBottom: 7 }}>AI Reply Options — Click to select</div>
          {options.map((opt, i) => (
            <button key={i} onClick={() => { setSelOpt(i); setText(opt); }} style={{ width: '100%', textAlign: 'left', padding: '9px 13px', border: `1.5px solid ${selOpt === i ? C.navy : C.border}`, borderRadius: 6, fontSize: 13, background: selOpt === i ? C.offWhite : C.white, color: C.text, marginBottom: 5, lineHeight: 1.6 }}>
              <span style={{ fontSize: 9, fontWeight: 700, color: C.textLight, marginRight: 8 }}>#{i + 1}</span>{opt}
            </button>
          ))}
        </div>
      )}
      <textarea value={text} onChange={e => setText(e.target.value)} rows={3} style={{ width: '100%', padding: '10px 14px', border: `1px solid ${C.border}`, borderRadius: 6, fontSize: 13, lineHeight: 1.6, resize: 'vertical', background: C.white, marginBottom: 12 }} />
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
        <Btn onClick={dismiss} variant="danger" style={{ fontSize: 11 }}>✕ Remove</Btn>
        <Btn onClick={regenerate} disabled={regen} style={{ fontSize: 11 }}><span className={regen ? 'spin' : ''}>↻</span>{regen ? 'Generating…' : 'Regenerate'}</Btn>
        <Btn onClick={saveDraft} style={{ fontSize: 11 }}>💾 Draft</Btn>
        <Btn onClick={send} disabled={sending || !text.trim()} variant="primary" style={{ fontSize: 11 }}>{sending ? 'Sending…' : '✈ Approve & Send'}</Btn>
      </div>
    </Card>
  );
}

// ─── CONTACTS ────────────────────────────────────────────────────────────────
function ContactsView({ contacts, conversations, onSetCategory, onUpdateContact }) {
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [showPw, setShowPw] = useState(false);
  const [personalUnlocked, setPersonalUnlocked] = useState(false);
  const [pw, setPw] = useState('');
  const [pwErr, setPwErr] = useState('');

  useEffect(() => {
    if (!selectedId) return;
    setLoadingMsgs(true);
    fetch(`/api/contacts/${selectedId}/messages`).then(r => r.json()).then(d => { setMessages(Array.isArray(d) ? d : []); setLoadingMsgs(false); }).catch(() => setLoadingMsgs(false));
  }, [selectedId]);

  useEffect(() => {
    if (!supabase || !selectedId) return;
    const ch = supabase.channel(`m-${selectedId}`).on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `contact_id=eq.${selectedId}` }, p => setMessages(prev => [p.new, ...prev])).subscribe();
    return () => supabase.removeChannel(ch);
  }, [selectedId]);

  const stats = { all: conversations.length, official: contacts.filter(c => c.category === 'official').length, personal: contacts.filter(c => c.category === 'personal').length, uncat: contacts.filter(c => !c.category).length, pending: conversations.filter(c => c.status === 'pending' && contacts.find(x => x.id === c.contact_id)?.category !== 'personal').length };
  const allRows = conversations.map(c => ({ ...c, contact: contacts.find(x => x.id === c.contact_id) })).filter(c => c.contact).filter(c => { if (filter === 'official') return c.contact.category === 'official'; if (filter === 'personal') return c.contact.category === 'personal'; if (filter === 'uncategorized') return !c.contact.category; if (filter === 'vvip') return c.contact.tag === 'VVIP'; if (filter === 'important') return c.contact.tag === 'Important'; if (filter === 'pending') return c.status === 'pending' && c.contact.category !== 'personal'; if (filter === 'done') return c.status === 'done'; return true; }).filter(c => !search || (c.contact.name || '').toLowerCase().includes(search.toLowerCase()) || (c.contact.number || '').includes(search) || (c.contact.company || '').toLowerCase().includes(search.toLowerCase())).sort((a, b) => new Date(b.last_message_at || 0) - new Date(a.last_message_at || 0));
  const selected = contacts.find(c => c.id === selectedId);

  const handlePersonalClick = () => { if (personalUnlocked) { setFilter('personal'); return; } setShowPw(true); };
  const submitPw = async () => { const res = await fetch('/api/auth/personal', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: pw }) }); if (res.ok) { setPersonalUnlocked(true); setFilter('personal'); setShowPw(false); setPw(''); setPwErr(''); } else setPwErr('Incorrect password'); };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: 'calc(100vh - 96px)', gap: 10 }}>
      {showPw && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 300 }} onClick={() => setShowPw(false)}>
          <Card style={{ width: 340, padding: 28 }} onClick={e => e.stopPropagation()}>
            <div style={{ fontFamily: "'DM Serif Display',serif", fontSize: 20, color: C.navy, marginBottom: 6 }}>🔒 Personal Chats</div>
            <div style={{ fontSize: 12, color: C.textMid, marginBottom: 18 }}>Enter password to view personal contacts</div>
            <input type="password" placeholder="Password" value={pw} onChange={e => setPw(e.target.value)} onKeyDown={e => e.key === 'Enter' && submitPw()} style={{ width: '100%', padding: '10px 14px', border: `1px solid ${C.border}`, borderRadius: 6, fontSize: 14, marginBottom: 8 }} autoFocus />
            {pwErr && <div style={{ fontSize: 11, color: C.red, marginBottom: 8 }}>{pwErr}</div>}
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}><Btn onClick={() => setShowPw(false)}>Cancel</Btn><Btn onClick={submitPw} variant="primary">Unlock</Btn></div>
          </Card>
        </div>
      )}
      <Card style={{ padding: '10px 14px', display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
        {[{ id: 'all', l: `All (${stats.all})` }, { id: 'uncategorized', l: `Uncat. (${stats.uncat})` }, { id: 'official', l: `Official (${stats.official})` }, { id: 'vvip', l: 'VVIP' }, { id: 'important', l: 'Important' }, { id: 'pending', l: `Pending (${stats.pending})` }, { id: 'done', l: 'Done' }].map(f => (
          <button key={f.id} onClick={() => setFilter(f.id)} style={{ padding: '5px 11px', borderRadius: 5, border: '1px solid', fontSize: 11, fontWeight: 500, background: filter === f.id ? C.navy : 'transparent', color: filter === f.id ? '#fff' : C.textMid, borderColor: filter === f.id ? C.navy : 'transparent' }}>{f.l}</button>
        ))}
        <button onClick={handlePersonalClick} style={{ padding: '5px 11px', borderRadius: 5, border: `1px solid ${filter === 'personal' ? '#e11d48' : '#fecdd3'}`, fontSize: 11, fontWeight: 500, background: filter === 'personal' ? '#e11d48' : '#fff1f2', color: filter === 'personal' ? '#fff' : '#e11d48' }}>
          {personalUnlocked ? '🔓' : '🔒'} Personal ({stats.personal})
        </button>
        <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 6, background: C.offWhite, border: `1px solid ${C.border}`, borderRadius: 6, padding: '6px 12px' }}>
          <span style={{ fontSize: 13, color: C.textLight }}>🔍</span>
          <input placeholder="Search…" value={search} onChange={e => setSearch(e.target.value)} style={{ border: 'none', background: 'transparent', fontSize: 12, width: 160 }} />
        </div>
      </Card>
      <div style={{ flex: 1, display: 'grid', gridTemplateColumns: '330px 1fr', gap: 10, minHeight: 0 }}>
        <Card style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
          <div style={{ padding: '10px 14px', borderBottom: `1px solid ${C.border}`, fontSize: 9, fontWeight: 700, letterSpacing: 1.5, textTransform: 'uppercase', color: C.textLight }}>Contacts · {allRows.length}</div>
          <div style={{ flex: 1, overflowY: 'auto' }}>
            {allRows.length === 0 && <div style={{ padding: 24, textAlign: 'center', color: C.textLight, fontSize: 12 }}>No contacts match.</div>}
            {allRows.map(c => {
              const isActive = c.contact.id === selectedId;
              return (
                <div key={c.contact.id} onClick={() => setSelectedId(c.contact.id)} style={{ display: 'flex', alignItems: 'flex-start', gap: 10, padding: '11px 14px', borderBottom: `1px solid ${C.border}`, cursor: 'pointer', background: isActive ? C.offWhite : C.white, borderLeft: isActive ? `3px solid ${C.navy}` : '3px solid transparent' }}>
                  <Avatar name={c.contact.name} size={36} tag={c.contact.tag} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center' }}><span style={{ fontWeight: 600, fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.contact.name || c.contact.number}</span><TagChip tag={c.contact.tag} /></div>
                    <div style={{ fontSize: 10, color: C.textLight, marginTop: 2, fontFamily: "'JetBrains Mono',monospace" }}>{c.contact.number} · {fmtTime(c.last_message_at)}</div>
                    {c.last_message_preview && <div style={{ fontSize: 11, color: C.textMid, marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.last_message_preview}</div>}
                    <div style={{ display: 'flex', gap: 4, marginTop: 3, flexWrap: 'wrap' }}>
                      {!c.contact.category && <Chip color="#7c3aed" bg="#f5f3ff" border="#ddd6fe">needs categorizing</Chip>}
                      {c.contact.category === 'official' && <Chip color="#166534" bg="#f0fdf4" border="#bbf7d0">official</Chip>}
                      {c.contact.category === 'personal' && <Chip color="#9f1239" bg="#fff1f2" border="#fecdd3">personal</Chip>}
                      {c.status === 'pending' && c.contact.category !== 'personal' && <Chip color="#92400e" bg="#fffbeb" border="#fde68a">pending</Chip>}
                    </div>
                  </div>
                  {c.unread_count > 0 && <div style={{ minWidth: 20, height: 20, borderRadius: 10, background: C.navy, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, fontWeight: 700 }}>{c.unread_count}</div>}
                </div>
              );
            })}
          </div>
        </Card>
        <Card style={{ overflow: 'auto', padding: 22 }}>
          {selected ? <ContactDetail contact={selected} threadMsgs={[...messages].reverse()} loadingMsgs={loadingMsgs} onSetCategory={onSetCategory} onUpdateContact={onUpdateContact} /> : <div style={{ height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: C.textLight }}>Select a contact to view details</div>}
        </Card>
      </div>
    </div>
  );
}

function ContactDetail({ contact, threadMsgs, loadingMsgs, onSetCategory, onUpdateContact }) {
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ designation: '', company: '', region: '', preferred_form: '', bio: '', notes: '' });
  const [brief, setBrief] = useState('');
  const [briefLoading, setBriefLoading] = useState(false);

  useEffect(() => { setForm({ designation: contact.designation || '', company: contact.company || '', region: contact.region || '', preferred_form: contact.preferred_form || '', bio: contact.bio || '', notes: contact.notes || '' }); setEditing(false); setBrief(''); }, [contact.id]);

  const saveAll = async () => { const u = {}; for (const [k, v] of Object.entries(form)) { if (v !== (contact[k] || '')) u[k] = v; } if (Object.keys(u).length) await onUpdateContact(contact.id, u); setEditing(false); };
  const loadBrief = async () => { setBriefLoading(true); setBrief(''); const res = await fetch(`/api/contacts/${contact.id}/brief`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }); const d = await res.json().catch(() => ({})); setBrief(d.brief || ''); setBriefLoading(false); };

  return (
    <>
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, paddingBottom: 16, borderBottom: `1px solid ${C.border}`, marginBottom: 16 }}>
        <Avatar name={contact.name} size={52} tag={contact.tag} />
        <div style={{ flex: 1 }}>
          <div style={{ fontFamily: "'DM Serif Display',serif", fontSize: 20, color: C.navy, display: 'flex', alignItems: 'center' }}>{contact.name}<TagChip tag={contact.tag} /></div>
          <div style={{ fontSize: 11, color: C.textMid, marginTop: 3, fontFamily: "'JetBrains Mono',monospace" }}>{contact.number}{contact.company && ` · ${contact.designation || ''} @ ${contact.company}`}{contact.region && ` · ${contact.region}`}</div>
        </div>
        <Btn onClick={() => setEditing(!editing)} variant={editing ? 'primary' : 'secondary'} style={{ fontSize: 11 }}>{editing ? 'Cancel' : 'Edit'}</Btn>
      </div>

      {editing && (
        <Card style={{ padding: 14, marginBottom: 14, background: C.offWhite }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 10 }}>
            {[['designation', 'Role'], ['company', 'Company'], ['region', 'Region'], ['preferred_form', 'Address as']].map(([k, l]) => (
              <div key={k}><div style={{ fontSize: 9, textTransform: 'uppercase', letterSpacing: 1, color: C.textLight, marginBottom: 4 }}>{l}</div><input value={form[k]} onChange={e => setForm(f => ({ ...f, [k]: e.target.value }))} style={{ width: '100%', padding: '7px 10px', border: `1px solid ${C.border}`, borderRadius: 5, fontSize: 12 }} /></div>
            ))}
          </div>
          {[['bio', 'Background'], ['notes', 'Private notes']].map(([k, l]) => (
            <div key={k} style={{ marginBottom: 10 }}>
              <div style={{ fontSize: 9, textTransform: 'uppercase', letterSpacing: 1, color: C.textLight, marginBottom: 4 }}>{l}</div>
              <textarea value={form[k]} onChange={e => setForm(f => ({ ...f, [k]: e.target.value }))} rows={2} style={{ width: '100%', padding: '7px 10px', border: `1px solid ${C.border}`, borderRadius: 5, fontSize: 12, resize: 'vertical' }} />
            </div>
          ))}
          <Btn onClick={saveAll} variant="primary" style={{ fontSize: 11 }}>✓ Save</Btn>
        </Card>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 14 }}>
        <Card style={{ padding: 14 }}>
          <STitle>Category</STitle>
          <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
            {[['official', '💼 Official', contact.category === 'official', C.navy, '#fff'], ['personal', '❤️ Personal', contact.category === 'personal', '#e11d48', '#fff']].map(([cat, label, active, bg, fg]) => (
              <button key={cat} onClick={() => onSetCategory(contact.id, cat)} style={{ padding: '7px 14px', borderRadius: 5, border: `1px solid ${active ? bg : C.border}`, fontSize: 12, fontWeight: 500, background: active ? bg : C.white, color: active ? fg : C.textMid }}>{label}</button>
            ))}
            <button onClick={() => onSetCategory(contact.id, null)} style={{ padding: '7px 10px', borderRadius: 5, border: `1px solid ${C.border}`, background: C.white, color: C.textLight }}>✕</button>
          </div>
          <div style={{ fontSize: 11, color: C.textMid }}>
            {!contact.category && '⚠ Pick a category to activate AI'}
            {contact.category === 'official' && '✓ Official — AI suggestions active'}
            {contact.category === 'personal' && '🔕 Personal — logged silently'}
          </div>
        </Card>
        {contact.category === 'official' && (
          <Card style={{ padding: 14 }}>
            <STitle>Priority</STitle>
            <div style={{ display: 'flex', gap: 8 }}>
              {['VVIP', 'Important', 'Normal'].map(t => (
                <button key={t} onClick={() => onUpdateContact(contact.id, { tag: t })} style={{ padding: '7px 14px', borderRadius: 5, border: `1px solid ${contact.tag === t ? C.navy : C.border}`, fontSize: 12, fontWeight: 500, background: contact.tag === t ? C.navy : C.white, color: contact.tag === t ? '#fff' : C.textMid }}>{t}</button>
              ))}
            </div>
          </Card>
        )}
      </div>

      <Card style={{ padding: 16, marginBottom: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
          <STitle style={{ marginBottom: 0 }}>AI Intelligence Brief</STitle>
          <Btn onClick={loadBrief} disabled={briefLoading} variant="primary" style={{ fontSize: 10, padding: '5px 12px' }}><span className={briefLoading ? 'spin' : ''}>✦</span>{briefLoading ? 'Generating…' : 'Generate'}</Btn>
        </div>
        {brief
          ? brief.split('\n').filter(l => l.trim()).map((line, i) => (
            <div key={i} style={{ display: 'flex', gap: 8, fontSize: 13, lineHeight: 1.6, marginBottom: 4 }}>
              <span style={{ color: C.navy, fontWeight: 700, flexShrink: 0 }}>•</span>
              <span>{line.replace(/^[•\-]\s*/, '')}</span>
            </div>
          ))
          : <div style={{ fontSize: 12, color: C.textLight, fontStyle: 'italic' }}>Click Generate for an AI summary of this contact.</div>}
      </Card>

      <Card style={{ padding: 14, marginBottom: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
          <STitle style={{ marginBottom: 0 }}>Private Notes</STitle>
          <Btn onClick={() => onUpdateContact(contact.id, { notes: form.notes })} variant="primary" style={{ fontSize: 10, padding: '4px 10px' }}>Save</Btn>
        </div>
        <textarea value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} rows={3} placeholder="Add private notes…" style={{ width: '100%', padding: '10px 12px', border: `1px solid ${C.border}`, borderRadius: 5, fontSize: 13, resize: 'vertical', lineHeight: 1.6 }} />
      </Card>

      <STitle>Message Thread (last 90 days)</STitle>
      {loadingMsgs ? <div style={{ textAlign: 'center', padding: 20, color: C.textLight, fontSize: 12 }}>Loading…</div>
        : threadMsgs.length === 0 ? <div style={{ padding: 20, color: C.textLight, fontSize: 12, fontStyle: 'italic', textAlign: 'center' }}>No messages yet.</div>
        : <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {threadMsgs.map(m => (
            <div key={m.id}>
              {m.original_language && m.original_language !== 'English' && m.direction === 'incoming' && (
                <div style={{ fontSize: 9, color: C.textLight, marginBottom: 2, marginLeft: 2 }}>🌐 {m.original_language} — translated</div>
              )}
              <div style={{ maxWidth: '78%', padding: '10px 14px', background: m.direction === 'incoming' ? C.offWhite : C.navy, color: m.direction === 'incoming' ? C.text : '#fff', borderRadius: m.direction === 'incoming' ? '12px 12px 12px 2px' : '12px 12px 2px 12px', fontSize: 13, lineHeight: 1.5, marginLeft: m.direction === 'outgoing' ? 'auto' : 0, border: `1px solid ${m.direction === 'incoming' ? C.border : 'transparent'}` }}>
                {m.body && m.body.startsWith('📄') ? (
                <div>
                  {m.body.split('\n').map((line, i) => (
                    <div key={i} style={{ display: 'flex', gap: 6, marginBottom: i === 0 ? 6 : 2 }}>
                      {i === 0
                        ? <span style={{ fontWeight: 600 }}>{line}</span>
                        : <><span style={{ color: m.direction === 'incoming' ? C.navy : C.gold, fontWeight: 700, flexShrink: 0 }}>•</span><span>{line.replace(/^[•\-]\s*/, '')}</span></>
                      }
                    </div>
                  ))}
                </div>
              ) : m.body}
                <div style={{ fontSize: 9, opacity: 0.4, marginTop: 3, textAlign: m.direction === 'outgoing' ? 'right' : 'left' }}>{fmtTime(m.timestamp)}</div>
              </div>
            </div>
          ))}
        </div>}
    </>
  );
}

// ─── INTELLIGENCE ────────────────────────────────────────────────────────────
function IntelligenceView({ contacts, onUpdateContact }) {
  const [search, setSearch] = useState('');
  const [webQuery, setWebQuery] = useState('');
  const [webResults, setWebResults] = useState([]);
  const [webLoading, setWebLoading] = useState(false);
  const [selected, setSelected] = useState(null);
  const [profile, setProfile] = useState('');
  const [profileLoading, setProfileLoading] = useState(false);
  const [replyOptions, setReplyOptions] = useState([]);
  const [replyLoading, setReplyLoading] = useState(false);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [linkAnalysis, setLinkAnalysis] = useState('');
  const [linkAnalysisLoading, setLinkAnalysisLoading] = useState(false);

  const analyzeLinks = async () => {
    if (!webResults.length) return;
    setLinkAnalysisLoading(true);
    setLinkAnalysis('');
    const res = await fetch('/api/search/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ webResults })
    });
    const d = await res.json().catch(() => ({}));
    setLinkAnalysis(d.summary || '');
    setLinkAnalysisLoading(false);
  };

  const vvips = contacts.filter(c => c.tag === 'VVIP' || c.tag === 'Important');
  const filtered = search.trim() ? vvips.filter(c => [c.name, c.company, c.region, c.designation, c.number].some(f => f?.toLowerCase().includes(search.toLowerCase()))) : vvips;

  const selectContact = (c) => { setSelected(c); setProfile(c.bio || ''); setWebResults([]); setReplyOptions([]); setWebQuery(`${c.name} ${c.company || ''} ${c.region || ''} real estate Dubai`); };

  const searchWeb = async () => { if (!webQuery.trim()) return; setWebLoading(true); setWebResults([]); const res = await fetch('/api/search/person', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query: webQuery }) }); const d = await res.json().catch(() => ({})); setWebResults(d.results || []); setWebLoading(false); };

  const generateProfile = async () => {
    if (!selected) return;
    setProfileLoading(true); setProfile('');
    const res = await fetch(`/api/contacts/${selected.id}/intelligence`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ webResults }) });
    const d = await res.json().catch(() => ({}));
    setProfile(d.profile || '');
    // Update local state with saved bio
    if (d.contact) { setSelected(d.contact); onUpdateContact(selected.id, { bio: d.profile }); }
    setProfileLoading(false);
  };

  const generateReplies = async () => { if (!selected) return; setReplyLoading(true); const res = await fetch(`/api/contacts/${selected.id}/reply-options`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ context: profile, webResults }) }); const d = await res.json().catch(() => ({})); setReplyOptions(d.options || []); setReplyLoading(false); };

  const downloadPDF = async () => {
    if (!selected) return;
    setPdfLoading(true);
    const res = await fetch(`/api/contacts/${selected.id}/pdf`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ profile, webResults }) });
    if (res.ok) { const blob = await res.blob(); const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = `${(selected.name || 'contact').replace(/\s+/g, '_')}_Intelligence_Brief.pdf`; a.click(); URL.revokeObjectURL(url); } else alert('PDF failed');
    setPdfLoading(false);
  };

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '280px 1fr', gap: 14, height: 'calc(100vh - 96px)' }}>
      <Card style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <div style={{ padding: '13px 14px', borderBottom: `1px solid ${C.border}` }}>
          <div style={{ fontFamily: "'DM Serif Display',serif", fontSize: 15, color: C.navy, marginBottom: 8 }}>Intelligence Centre</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, background: C.offWhite, border: `1px solid ${C.border}`, borderRadius: 6, padding: '6px 10px' }}>
            <span style={{ color: C.textLight }}>🔍</span>
            <input placeholder="Search VVIP contacts…" value={search} onChange={e => setSearch(e.target.value)} style={{ border: 'none', background: 'transparent', flex: 1, fontSize: 12 }} />
          </div>
        </div>
        <div style={{ flex: 1, overflowY: 'auto' }}>
          {filtered.length === 0 && <div style={{ padding: 20, textAlign: 'center', color: C.textLight, fontSize: 12 }}>No VVIP/Important contacts. Mark in Contacts tab.</div>}
          {filtered.map(c => (
            <div key={c.id} onClick={() => selectContact(c)} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '11px 14px', borderBottom: `1px solid ${C.border}`, cursor: 'pointer', background: selected?.id === c.id ? C.offWhite : C.white, borderLeft: selected?.id === c.id ? `3px solid ${C.navy}` : '3px solid transparent' }}>
              <Avatar name={c.name} size={36} tag={c.tag} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center' }}><span style={{ fontWeight: 600, fontSize: 13 }}>{c.name}</span><TagChip tag={c.tag} /></div>
                <div style={{ fontSize: 11, color: C.textLight, marginTop: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{[c.designation, c.company, c.region].filter(Boolean).join(' · ') || c.number}</div>
                {c.bio && <div style={{ fontSize: 9, color: C.green, marginTop: 2 }}>✓ Profile saved</div>}
              </div>
            </div>
          ))}
        </div>
      </Card>

      <div style={{ overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
        {selected ? (
          <>
            <Card style={{ padding: 18 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                <Avatar name={selected.name} size={52} tag={selected.tag} />
                <div style={{ flex: 1 }}>
                  <div style={{ fontFamily: "'DM Serif Display',serif", fontSize: 20, color: C.navy, display: 'flex', alignItems: 'center' }}>{selected.name}<TagChip tag={selected.tag} /></div>
                  <div style={{ fontSize: 12, color: C.textMid, marginTop: 3 }}>{[selected.designation, selected.company, selected.region].filter(Boolean).join(' · ')}</div>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <Btn onClick={generateProfile} disabled={profileLoading} variant="primary" style={{ fontSize: 11 }}><span className={profileLoading ? 'spin' : ''}>✦</span>{profileLoading ? 'Generating…' : 'Generate Profile'}</Btn>
                  <Btn onClick={downloadPDF} disabled={pdfLoading || !profile} style={{ fontSize: 11 }}>📄 {pdfLoading ? 'Generating…' : 'Download PDF'}</Btn>
                </div>
              </div>
            </Card>

            {/* Web search */}
            <Card style={{ padding: 16 }}>
              <STitle>🌐 Web Research (Apify)</STitle>
              <div style={{ display: 'flex', gap: 8, marginBottom: webResults.length > 0 ? 12 : 0 }}>
                <input value={webQuery} onChange={e => setWebQuery(e.target.value)} onKeyDown={e => e.key === 'Enter' && searchWeb()} style={{ flex: 1, padding: '9px 14px', border: `1px solid ${C.border}`, borderRadius: 6, fontSize: 13 }} />
                <Btn onClick={searchWeb} disabled={webLoading || !webQuery.trim()} variant="primary" style={{ fontSize: 11 }}>{webLoading ? 'Searching…' : 'Search'}</Btn>
              </div>
              {webResults.length > 0 && (
                <>
                <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
                  <button onClick={analyzeLinks} disabled={linkAnalysisLoading}
                    style={{ padding: '7px 14px', border: '1px solid ' + C.navy, borderRadius: 6, background: C.navy, color: '#fff', fontSize: 11, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 5 }}>
                    <span className={linkAnalysisLoading ? 'spin' : ''}>&#x2726;</span>
                    {linkAnalysisLoading ? 'Analyzing all links...' : 'Analyze All Links with AI'}
                  </button>
                </div>
                {linkAnalysis && (
                  <div style={{ background: '#0f1f38', borderRadius: 6, padding: 14, marginBottom: 10 }}>
                    <div style={{ fontSize: 9, fontWeight: 700, letterSpacing: 1.5, textTransform: 'uppercase', color: C.gold, marginBottom: 8 }}>AI LINK ANALYSIS</div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      {linkAnalysis.split('\n').filter(l => l.trim()).map((line, i) => (
                        <div key={i} style={{ display: 'flex', gap: 8, fontSize: 12, lineHeight: 1.6, color: 'rgba(255,255,255,0.82)' }}>
                          <span style={{ color: C.gold, fontWeight: 700, flexShrink: 0 }}>&#x2022;</span>
                          <span>{line.replace(/^[\u2022\-]\s*/, '')}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {webResults.map((r, i) => (
                    <a key={i} href={r.url} target="_blank" rel="noreferrer" style={{ padding: '10px 14px', background: C.offWhite, border: `1px solid ${C.border}`, borderRadius: 6, textDecoration: 'none', color: C.text, display: 'block' }}>
                      <div style={{ fontSize: 12, fontWeight: 600, color: C.navy, marginBottom: 2 }}>{r.title}</div>
                      <div style={{ fontSize: 11, color: C.textMid, lineHeight: 1.5 }}>{(r.description || '').slice(0, 130)}…</div>
                    </a>
                  ))}
                </div>
                </>
              )}
            </Card>

            {/* Profile — saved to contact */}
            <Card style={{ padding: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                <STitle style={{ marginBottom: 0 }}>Intelligence Profile {profile && <span style={{ fontSize: 9, color: C.green, fontWeight: 600, marginLeft: 8 }}>✓ SAVED TO CONTACT</span>}</STitle>
                <Btn onClick={generateReplies} disabled={replyLoading} variant="primary" style={{ fontSize: 10, padding: '5px 12px' }}><span className={replyLoading ? 'spin' : ''}>✦</span>{replyLoading ? 'Generating…' : 'Smart Replies'}</Btn>
              </div>
              {profile ? (
                <div>
                  {profile.split('\n').filter(l => l.trim()).map((line, i) => {
                    const isH = line.match(/^[A-Z\s]+:/) && line.length < 40;
                    const isB = line.startsWith('•') || line.startsWith('-');
                    const text = line.replace(/^[•\-\*]\s*/, '').trim();
                    if (isH) return <div key={i} style={{ fontWeight: 700, fontSize: 10, letterSpacing: 1.2, textTransform: 'uppercase', color: C.navy, marginTop: 14, marginBottom: 6 }}>{line}</div>;
                    if (isB) return <div key={i} style={{ display: 'flex', gap: 8, fontSize: 13, lineHeight: 1.6, marginBottom: 3 }}><span style={{ color: C.navy, fontWeight: 700, flexShrink: 0 }}>•</span><span>{text}</span></div>;
                    return <div key={i} style={{ fontSize: 13, lineHeight: 1.6, color: C.text, marginBottom: 3 }}>{line}</div>;
                  })}
                </div>
              ) : (
                <div style={{ fontSize: 12, color: C.textLight, fontStyle: 'italic' }}>Click "Generate Profile" to create an AI intelligence profile. It will be saved automatically to the contact.</div>
              )}
            </Card>

            {/* Smart replies */}
            {replyOptions.length > 0 && (
              <Card style={{ padding: 16 }}>
                <STitle>Smart Reply Options</STitle>
                {replyOptions.map((opt, i) => (
                  <div key={i} style={{ padding: '10px 14px', background: C.offWhite, border: `1px solid ${C.border}`, borderRadius: 6, fontSize: 13, lineHeight: 1.6, marginBottom: 6, display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                    <div><span style={{ fontSize: 9, fontWeight: 700, color: C.textLight, marginRight: 8 }}>#{i + 1}</span>{opt}</div>
                    <button onClick={() => navigator.clipboard.writeText(opt).then(() => alert('Copied!'))} style={{ padding: '3px 10px', border: `1px solid ${C.border}`, borderRadius: 4, fontSize: 10, background: C.white, color: C.textMid, flexShrink: 0 }}>Copy</button>
                  </div>
                ))}
              </Card>
            )}
          </>
        ) : (
          <Card style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: 60, color: C.textLight }}>
            <div style={{ fontFamily: "'DM Serif Display',serif", fontSize: 22, color: C.navy, marginBottom: 8 }}>Intelligence Centre</div>
            <div style={{ fontSize: 13 }}>Select a VVIP contact to generate their intelligence profile and download PDF</div>
          </Card>
        )}
      </div>
    </div>
  );
}


// ─── WEB INTELLIGENCE VIEW ────────────────────────────────────────────────────
function WebIntelView() {
  const [query, setQuery] = useState('');
  const [name, setName] = useState('');
  const [searching, setSearching] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [downloadingDocx, setDownloadingDocx] = useState(false);
  const [webResults, setWebResults] = useState([]);
  const [profile, setProfile] = useState('');
  const [analyzed, setAnalyzed] = useState('');
  const [analyzingLinks, setAnalyzingLinks] = useState(false);

  const searchWeb = async () => {
    if (!query.trim()) return;
    setSearching(true); setWebResults([]); setProfile(''); setAnalyzed('');
    const res = await fetch('/api/search/person', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query }) });
    const d = await res.json().catch(() => ({}));
    setWebResults(d.results || []);
    setSearching(false);
  };

  const analyzeLinks = async () => {
    if (!webResults.length) return;
    setAnalyzingLinks(true); setAnalyzed('');
    const res = await fetch('/api/search/analyze', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ webResults }) });
    const d = await res.json().catch(() => ({}));
    setAnalyzed(d.summary || '');
    setAnalyzingLinks(false);
  };

  const generateProfile = async () => {
    if (!name.trim()) { alert('Enter the person\'s name first'); return; }
    setGenerating(true); setProfile('');
    // Create a temporary contact object for the intelligence API
    const tempContact = { id: 'temp', name, designation: '', company: '', region: '', tag: 'VVIP', bio: analyzed || '', notes: '' };
    const res = await fetch('/api/intelligence/generate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ contact: tempContact, webResults }) });
    const d = await res.json().catch(() => ({}));
    setProfile(d.profile || '');
    setGenerating(false);
  };

  const downloadDocx = async () => {
    if (!name.trim() || !profile) { alert('Generate profile first'); return; }
    setDownloadingDocx(true);
    const res = await fetch('/api/intelligence/docx', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, profile, webResults, searchQuery: query }) });
    if (res.ok) {
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = name.replace(/\s+/g, '_') + '_Intelligence_Brief.docx';
      a.click();
      URL.revokeObjectURL(url);
    } else { alert('DOCX generation failed'); }
    setDownloadingDocx(false);
  };

  return (
    <div style={{ maxWidth: 960, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Header */}
      <div>
        <h1 style={{ fontFamily: "'DM Serif Display',serif", fontSize: 24, color: C.navy }}>Web Intelligence</h1>
        <p style={{ fontSize: 13, color: C.textMid, marginTop: 4 }}>Search any person → AI generates structured intelligence profile → Download as Word document</p>
      </div>

      {/* Search */}
      <Card style={{ padding: 20 }}>
        <STitle>Search Person</STitle>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 240px', gap: 10, marginBottom: 10 }}>
          <div>
            <div style={{ fontSize: 10, color: C.textLight, textTransform: 'uppercase', letterSpacing: 1, marginBottom: 5 }}>Person\'s Name</div>
            <input value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Mounir Haidar"
              style={{ width: '100%', padding: '9px 14px', border: `1px solid ${C.border}`, borderRadius: 6, fontSize: 13 }} />
          </div>
          <div>
            <div style={{ fontSize: 10, color: C.textLight, textTransform: 'uppercase', letterSpacing: 1, marginBottom: 5 }}>Role / Company (optional)</div>
            <input value={query.replace(name, '').trim()} onChange={e => setQuery(name + ' ' + e.target.value)}
              placeholder="e.g. JIIC Abu Dhabi real estate"
              style={{ width: '100%', padding: '9px 14px', border: `1px solid ${C.border}`, borderRadius: 6, fontSize: 13 }} />
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <Btn onClick={() => { if (!query.trim()) setQuery(name); searchWeb(); }} disabled={searching || !name.trim()} variant="primary" style={{ fontSize: 12 }}>
            <span className={searching ? 'spin' : ''}>🔍</span>{searching ? 'Searching...' : 'Search Web (Apify)'}
          </Btn>
          {webResults.length > 0 && (
            <Btn onClick={analyzeLinks} disabled={analyzingLinks} style={{ fontSize: 12 }}>
              <span className={analyzingLinks ? 'spin' : ''}>✦</span>{analyzingLinks ? 'Analyzing...' : 'Analyze All Links with AI'}
            </Btn>
          )}
          {(webResults.length > 0 || analyzed) && (
            <Btn onClick={generateProfile} disabled={generating || !name.trim()} variant="primary" style={{ fontSize: 12 }}>
              <span className={generating ? 'spin' : ''}>✦</span>{generating ? 'Generating Profile...' : 'Generate Intelligence Profile'}
            </Btn>
          )}
          {profile && (
            <Btn onClick={downloadDocx} disabled={downloadingDocx} style={{ fontSize: 12, marginLeft: 'auto', background: C.navy, color: '#fff', border: 'none' }}>
              📄 {downloadingDocx ? 'Generating...' : 'Download Word Doc'}
            </Btn>
          )}
        </div>
      </Card>

      {/* Web Results */}
      {webResults.length > 0 && (
        <Card style={{ padding: 18 }}>
          <STitle>Web Search Results ({webResults.length})</STitle>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {webResults.map((r, i) => (
              <a key={i} href={r.url} target="_blank" rel="noreferrer"
                style={{ padding: '10px 14px', background: C.offWhite, border: `1px solid ${C.border}`, borderRadius: 6, textDecoration: 'none', color: C.text, display: 'block' }}>
                <div style={{ fontSize: 13, fontWeight: 600, color: C.navy, marginBottom: 3 }}>{r.title}</div>
                <div style={{ fontSize: 11, color: C.textMid, lineHeight: 1.5 }}>{(r.description || '').slice(0, 160)}</div>
                <div style={{ fontSize: 9, color: C.textLight, marginTop: 4, fontFamily: "'JetBrains Mono',monospace" }}>{(r.url || '').slice(0, 80)}</div>
              </a>
            ))}
          </div>
        </Card>
      )}

      {/* AI Link Analysis */}
      {analyzed && (
        <Card style={{ padding: 18, background: '#f0f9ff', border: '1px solid #bae6fd' }}>
          <STitle style={{ color: '#0369a1' }}>AI Analysis of Web Sources</STitle>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
            {analyzed.split('\n').filter(l => l.trim()).map((line, i) => (
              <div key={i} style={{ display: 'flex', gap: 8, fontSize: 13, lineHeight: 1.6 }}>
                <span style={{ color: '#0369a1', fontWeight: 700, flexShrink: 0 }}>•</span>
                <span>{line.replace(/^[•\-]\s*/, '')}</span>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Intelligence Profile */}
      {profile && (
        <Card style={{ padding: 20 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
            <STitle style={{ marginBottom: 0 }}>Intelligence Profile — {name}</STitle>
            <Btn onClick={downloadDocx} disabled={downloadingDocx} variant="primary" style={{ fontSize: 11 }}>
              📄 {downloadingDocx ? 'Generating...' : 'Download Word Doc'}
            </Btn>
          </div>
          <div style={{ background: C.offWhite, border: `1px solid ${C.border}`, borderRadius: 6, padding: 20 }}>
            {profile.split('\n').filter(l => l.trim()).map((line, i) => {
              const isHeading = line.match(/^[A-Z][A-Z\s]+:?$/) && line.length < 40;
              const isBullet = line.startsWith('•') || line.startsWith('-');
              const text = line.replace(/^[•\-\*]\s*/, '').trim();
              if (isHeading) return (
                <div key={i} style={{ fontWeight: 700, fontSize: 12, letterSpacing: 1.2, textTransform: 'uppercase', color: C.navy, marginTop: 16, marginBottom: 6, paddingBottom: 4, borderBottom: `1px solid ${C.border}` }}>{line}</div>
              );
              if (isBullet) return (
                <div key={i} style={{ display: 'flex', gap: 8, fontSize: 13, lineHeight: 1.7, marginBottom: 3 }}>
                  <span style={{ color: C.navy, fontWeight: 700, flexShrink: 0 }}>•</span><span>{text}</span>
                </div>
              );
              return <p key={i} style={{ fontSize: 13, lineHeight: 1.7, marginBottom: 8, color: C.text }}>{line}</p>;
            })}
          </div>
          <div style={{ marginTop: 12, padding: '10px 14px', background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 6, fontSize: 11, color: '#92400e' }}>
            📄 The Word document will match the Mounir Haidar format with: Name header, Snapshot table, Profile, Career Highlights, Intelligence Notes, and Web Sources. Add photo manually in Word.
          </div>
        </Card>
      )}
    </div>
  );
}

// ─── ANALYTICS ────────────────────────────────────────────────────────────────
function AnalyticsView() {
  const [period, setPeriod] = useState('7d');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [brief, setBrief] = useState('');
  const [briefLoading, setBriefLoading] = useState(false);

  const load = useCallback(async (p) => {
    setLoading(true);
    const res = await fetch(`/api/analytics?period=${p}`);
    const d = await res.json().catch(() => ({}));
    setData(d); setLoading(false);
  }, []);

  useEffect(() => { load(period); }, [period]);

  const generateBrief = async () => {
    if (!data) return;
    setBriefLoading(true); setBrief('');
    const stats = { totalReceived: data.totalReceived, totalSent: data.totalSent, responseRate: data.responseRate, unacknowledged: data.unacknowledged, vvipCount: data.vvip, avgResponseTime: 'N/A', topContact: data.topContacts?.[0]?.contact?.name || 'N/A', peakHour: data.peakHour, period };
    const res = await fetch('/api/analytics/brief', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ stats }) });
    const d = await res.json().catch(() => ({}));
    setBrief(d.brief || ''); setBriefLoading(false);
  };

  const pLabels = { '24h': 'Last 24 Hours', '3d': 'Last 3 Days', '7d': 'Last 7 Days', 'all': 'All Time (90 days)' };

  const CustomTooltip = ({ active, payload, label }) => {
    if (!active || !payload?.length) return null;
    return <div style={{ background: C.white, border: `1px solid ${C.border}`, borderRadius: 6, padding: '8px 12px', fontSize: 11 }}><div style={{ fontWeight: 600, color: C.navy, marginBottom: 4 }}>{label}</div>{payload.map((p, i) => <div key={i} style={{ color: p.color }}>{p.name}: {p.value}</div>)}</div>;
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Period + AI Brief header */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <div><h1 style={{ fontFamily: "'DM Serif Display',serif", fontSize: 22, color: C.navy }}>Analytics</h1><p style={{ fontSize: 12, color: C.textMid, marginTop: 2 }}>{pLabels[period]}</p></div>
        <div style={{ display: 'flex', gap: 5, marginLeft: 'auto' }}>
          {Object.entries(pLabels).map(([p, l]) => (
            <button key={p} onClick={() => setPeriod(p)} style={{ padding: '6px 14px', borderRadius: 6, border: `1px solid ${period === p ? C.navy : C.border}`, fontSize: 11, fontWeight: 500, background: period === p ? C.navy : C.white, color: period === p ? '#fff' : C.textMid }}>
              {p === '24h' ? '24H' : p === '3d' ? '3D' : p === '7d' ? '7D' : 'All'}
            </button>
          ))}
        </div>
        <button onClick={() => load(period)} style={{ padding: '6px 12px', borderRadius: 6, border: `1px solid ${C.border}`, background: C.white, color: C.textMid, fontSize: 11 }}>↻</button>
      </div>

      {loading ? (
        <Card style={{ padding: 60, textAlign: 'center' }}><div className="spin" style={{ fontSize: 24, color: C.navy, display: 'inline-block' }}>↻</div></Card>
      ) : data ? (
        <>
          {/* AI Executive Brief — TOP */}
          <Card style={{ background: C.navy, padding: 20 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: brief ? 14 : 0 }}>
              <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: 1.5, textTransform: 'uppercase', color: C.gold }}>Executive AI Brief</div>
              <Btn onClick={generateBrief} disabled={briefLoading} style={{ fontSize: 10, padding: '5px 12px', background: 'rgba(255,255,255,0.1)', color: '#fff', border: '1px solid rgba(255,255,255,0.2)' }}><span className={briefLoading ? 'spin' : ''}>✦</span>{briefLoading ? 'Generating…' : 'Generate Brief'}</Btn>
            </div>
            {brief
              ? brief.split('\n').filter(l => l.trim()).map((line, i) => (
                <div key={i} style={{ display: 'flex', gap: 8, fontSize: 13, lineHeight: 1.7, color: 'rgba(255,255,255,0.85)', marginTop: 4 }}>
                  <span style={{ color: C.gold, fontWeight: 700, flexShrink: 0 }}>•</span><span>{line.replace(/^[•\-]\s*/, '')}</span>
                </div>
              ))
              : <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.3)', fontStyle: 'italic', marginTop: 8 }}>Click Generate Brief for an AI executive summary of your communication patterns.</div>}
          </Card>

          {/* KPIs */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 10 }}>
            {[
              { l: 'Messages Received', v: data.totalReceived, icon: '📩', c: C.blue },
              { l: 'Replies Sent', v: data.totalSent, icon: '✈️', c: C.green },
              { l: 'Response Rate', v: `${data.responseRate}%`, icon: '📊', c: data.responseRate >= 70 ? C.green : data.responseRate >= 40 ? C.amber : C.red },
              { l: 'Unacknowledged', v: data.unacknowledged, icon: '⚠️', c: data.unacknowledged > 0 ? C.red : C.green },
              { l: 'Active Convs.', v: data.activeConversations, icon: '💬', c: C.navy },
            ].map(({ l, v, icon, c }) => (
              <Card key={l} style={{ padding: 18, textAlign: 'center' }}>
                <div style={{ fontSize: 24, marginBottom: 8 }}>{icon}</div>
                <div style={{ fontFamily: "'DM Serif Display',serif", fontSize: 28, fontWeight: 700, color: c }}>{v}</div>
                <div style={{ fontSize: 9, color: C.textLight, letterSpacing: 1, textTransform: 'uppercase', marginTop: 4 }}>{l}</div>
              </Card>
            ))}
          </div>

          {/* Charts row 1 */}
          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 14 }}>
            <Card style={{ padding: 18 }}>
              <STitle>Daily Message Volume</STitle>
              <ResponsiveContainer width="100%" height={200}>
                <BarChart data={data.dailyData} margin={{ top: 0, right: 10, left: -20, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={C.border} />
                  <XAxis dataKey="date" tick={{ fontSize: 10, fill: C.textLight }} />
                  <YAxis tick={{ fontSize: 10, fill: C.textLight }} />
                  <Tooltip content={<CustomTooltip />} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="received" name="Received" fill={C.blue} radius={[3, 3, 0, 0]} />
                  <Bar dataKey="sent" name="Sent" fill={C.green} radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </Card>

            <Card style={{ padding: 18 }}>
              <STitle>Contact Categories</STitle>
              <ResponsiveContainer width="100%" height={200}>
                <PieChart>
                  <Pie data={data.categoryData} cx="50%" cy="50%" innerRadius={50} outerRadius={80} dataKey="value" paddingAngle={3}>
                    {data.categoryData?.map((entry, i) => <Cell key={i} fill={entry.color} />)}
                  </Pie>
                  <Tooltip formatter={(v, n) => [v, n]} />
                  <Legend wrapperStyle={{ fontSize: 10 }} />
                </PieChart>
              </ResponsiveContainer>
            </Card>
          </div>

          {/* Charts row 2 */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <Card style={{ padding: 18 }}>
              <STitle>Hourly Message Activity</STitle>
              <ResponsiveContainer width="100%" height={180}>
                <BarChart data={data.hourlyData?.filter((_, i) => i % 2 === 0)} margin={{ top: 0, right: 10, left: -25, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={C.border} />
                  <XAxis dataKey="hour" tick={{ fontSize: 9, fill: C.textLight }} />
                  <YAxis tick={{ fontSize: 9, fill: C.textLight }} />
                  <Tooltip content={<CustomTooltip />} />
                  <Bar dataKey="count" name="Messages" fill={C.navy} radius={[2, 2, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </Card>

            <Card style={{ padding: 18 }}>
              <STitle>Priority Breakdown</STitle>
              <ResponsiveContainer width="100%" height={180}>
                <PieChart>
                  <Pie data={data.tagData} cx="50%" cy="50%" outerRadius={75} dataKey="value" paddingAngle={3} label={({ name, value }) => `${name}: ${value}`} labelLine={false}>
                    {data.tagData?.map((entry, i) => <Cell key={i} fill={entry.color} />)}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            </Card>
          </div>

          {/* Bottom row */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            {/* Unacknowledged */}
            <Card style={{ padding: 18 }}>
              <STitle>Unacknowledged — Needs Attention</STitle>
              {data.unackContacts?.length === 0
                ? <div style={{ fontSize: 12, color: C.green, fontStyle: 'italic' }}>✓ All conversations acknowledged</div>
                : data.unackContacts?.map((c, i) => (
                  <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 0', borderBottom: i < data.unackContacts.length - 1 ? `1px solid ${C.border}` : 'none' }}>
                    <Avatar name={c.name} size={32} tag={c.tag} />
                    <div style={{ flex: 1 }}><div style={{ fontSize: 13, fontWeight: 600 }}>{c.name}</div><div style={{ fontSize: 11, color: C.textLight }}>{c.company || c.number}</div></div>
                    <TagChip tag={c.tag} />
                  </div>
                ))}
            </Card>

            {/* Top contacts */}
            <Card style={{ padding: 18 }}>
              <STitle>Most Active Contacts</STitle>
              {data.topContacts?.slice(0, 5).map((tc, i) => (
                <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderBottom: i < 4 ? `1px solid ${C.border}` : 'none' }}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: C.textLight, width: 20 }}>#{i + 1}</div>
                  <Avatar name={tc.contact?.name} size={30} tag={tc.contact?.tag} />
                  <div style={{ flex: 1 }}><div style={{ fontSize: 13, fontWeight: 600 }}>{tc.contact?.name}</div><div style={{ fontSize: 10, color: C.textLight }}>{tc.contact?.company || tc.contact?.number}</div></div>
                  <div style={{ display: 'flex', gap: 10 }}>
                    <div style={{ textAlign: 'center' }}><div style={{ fontSize: 14, fontWeight: 700, color: C.blue }}>{tc.in}</div><div style={{ fontSize: 8, color: C.textLight }}>rcv</div></div>
                    <div style={{ textAlign: 'center' }}><div style={{ fontSize: 14, fontWeight: 700, color: C.green }}>{tc.out}</div><div style={{ fontSize: 8, color: C.textLight }}>sent</div></div>
                  </div>
                </div>
              ))}
            </Card>
          </div>
        </>
      ) : null}
    </div>
  );
}

// ─── LIVE ─────────────────────────────────────────────────────────────────────
function LiveView({ pending, bStats, onReload }) {
  const [now, setNow] = useState(new Date());
  const [summary, setSummary] = useState(null);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [lastRefresh, setLastRefresh] = useState(null);

  useEffect(() => { const t = setInterval(() => setNow(new Date()), 60000); return () => clearInterval(t); }, []);
  useEffect(() => {
    loadSummary();
    const t = setInterval(loadSummary, 3600000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => { const t = setInterval(onReload, 60000); return () => clearInterval(t); }, [onReload]);

  const loadSummary = async (force = false) => {
    setSummaryLoading(true);
    const res = await fetch('/api/live/summary' + (force ? '?force=1' : ''));
    const d = await res.json().catch(() => ({}));
    setSummary(d);
    // Use server-provided generatedAt if available
    if (d.generatedAt) {
      setLastRefresh(new Date(d.generatedAt));
    } else {
      setLastRefresh(new Date());
    }
    setSummaryLoading(false);
  };

  const time = now.toLocaleTimeString('en-AE', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Dubai' });
  const date = now.toLocaleDateString('en-AE', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Dubai' });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <Card style={{ background: C.navy, padding: '18px 24px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div>
          <div style={{ fontFamily: "'DM Serif Display',serif", fontSize: 44, color: C.white, lineHeight: 1 }}>{time}</div>
          <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.4)', marginTop: 5 }}>{date} · Dubai</div>
        </div>
        <div style={{ display: 'flex', gap: 24 }}>
          {[{ l: 'Pending', v: bStats.total, c: bStats.total > 0 ? '#f87171' : C.green }, { l: 'VVIP', v: bStats.vvip, c: C.gold }, { l: 'Important', v: bStats.important, c: '#fb923c' }, { l: 'Drafts', v: bStats.drafted, c: '#a78bfa' }].map(({ l, v, c }) => (
            <div key={l} style={{ textAlign: 'center' }}>
              <div style={{ fontFamily: "'DM Serif Display',serif", fontSize: 36, color: c }}>{v}</div>
              <div style={{ fontSize: 9, color: 'rgba(255,255,255,0.35)', letterSpacing: 1.2, textTransform: 'uppercase' }}>{l}</div>
            </div>
          ))}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6 }}>
          <button onClick={() => loadSummary(true)} disabled={summaryLoading}
            style={{ padding: '7px 14px', borderRadius: 6, border: '1px solid rgba(255,255,255,0.25)', background: 'transparent', color: 'rgba(255,255,255,0.7)', fontSize: 11, display: 'flex', alignItems: 'center', gap: 5 }}>
            <span className={summaryLoading ? 'spin' : ''}>&#x21BB;</span>{summaryLoading ? 'Refreshing...' : 'Refresh Now'}
          </button>
          {lastRefresh && <div style={{ fontSize: 9, color: 'rgba(255,255,255,0.25)' }}>
            Generated: {lastRefresh.toLocaleTimeString()}
            {summary && summary.cached && ' (cached)'}
          </div>}
          {summary && summary.nextRefresh && <div style={{ fontSize: 9, color: 'rgba(255,255,255,0.15)' }}>
            Next: {new Date(summary.nextRefresh).toLocaleTimeString()}
          </div>}
        </div>
      </Card>

      <Card style={{ background: '#0f1f38', padding: 20, border: 'none' }}>
        <div style={{ fontSize: 9, fontWeight: 700, letterSpacing: 1.5, textTransform: 'uppercase', color: C.gold, marginBottom: 12 }}>
          24-Hour Executive Summary
        </div>
        {summaryLoading ? (
          <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.3)', fontStyle: 'italic' }}>Generating summary...</div>
        ) : summary && summary.aiSummary ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
            {summary.aiSummary.split('\n').filter(l => l.trim()).map((line, i) => (
              <div key={i} style={{ display: 'flex', gap: 8, fontSize: 13, lineHeight: 1.6, color: 'rgba(255,255,255,0.82)' }}>
                <span style={{ color: C.gold, fontWeight: 700, flexShrink: 0 }}>&#x2022;</span>
                <span>{line.replace(/^[\u2022\-]\s*/, '')}</span>
              </div>
            ))}
          </div>
        ) : (
          <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.3)', fontStyle: 'italic' }}>
            Click Refresh Now to generate the 24-hour executive summary.
          </div>
        )}
      </Card>

      {pending.length === 0 ? (
        <Card style={{ padding: '50px 24px', textAlign: 'center' }}>
          <div style={{ fontSize: 40, marginBottom: 10 }}>&#x2713;</div>
          <div style={{ fontFamily: "'DM Serif Display',serif", fontSize: 20, color: C.navy }}>Inbox Zero</div>
          <div style={{ fontSize: 12, color: C.textLight, marginTop: 6 }}>All conversations acknowledged</div>
        </Card>
      ) : (
        <div>
          <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: 1.5, textTransform: 'uppercase', color: C.navy, marginBottom: 10 }}>
            Unacknowledged &middot; {pending.length}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(340px,1fr))', gap: 10 }}>
            {pending.slice(0, 9).map(reply => <LiveCard key={reply.id} reply={reply} />)}
          </div>
        </div>
      )}
      {pending.length > 9 && <div style={{ textAlign: 'center', fontSize: 12, color: C.textLight }}>+{pending.length - 9} more</div>}
    </div>
  );
}

function LiveCard({ reply }) {
  const contact = reply.conversations && reply.conversations.contacts;
  if (!contact) return null;
  const [chatSummary, setChatSummary] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch('/api/live/contact/' + contact.id + '/summary')
      .then(r => r.json())
      .then(d => { setChatSummary(d.summary || ''); setLoading(false); })
      .catch(() => setLoading(false));
  }, [contact.id]);

  return (
    <Card style={{ padding: 16, borderLeft: '3px solid ' + (contact.tag === 'VVIP' ? C.gold : contact.tag === 'Important' ? '#f97316' : C.blue) }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
        <Avatar name={contact.name} size={36} tag={contact.tag} />
        <div style={{ flex: 1 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <span style={{ fontWeight: 600, fontSize: 14 }}>{contact.name}</span>
            <TagChip tag={contact.tag} />
          </div>
          <div style={{ fontSize: 10, color: C.textLight }}>{fmtTime(reply.created_at)}</div>
        </div>
        <div style={{ padding: '3px 8px', borderRadius: 4, background: '#fef2f2', border: '1px solid #fecaca', fontSize: 9, fontWeight: 600, color: C.red }}>PENDING</div>
      </div>
      <div style={{ padding: '7px 12px', background: C.offWhite, borderLeft: '2px solid ' + C.navy, fontSize: 12, fontStyle: 'italic', color: '#1e3a5f', borderRadius: 3, marginBottom: 8, lineHeight: 1.5 }}>
        "{reply.conversations && reply.conversations.last_message_preview ? reply.conversations.last_message_preview : '...'}"
      </div>
      <div style={{ fontSize: 11, color: '#0c4a6e', lineHeight: 1.6, background: '#f0f9ff', padding: '8px 12px', borderRadius: 5, border: '1px solid #bae6fd' }}>
        <span style={{ fontSize: 9, fontWeight: 700, color: '#0369a1', display: 'block', marginBottom: 2 }}>AI CONTEXT</span>
        {loading ? 'Generating context...' : (chatSummary || 'No recent conversation context.')}
      </div>
    </Card>
  );
}

// ─── POPUP ────────────────────────────────────────────────────────────────────
function MsgPopup({ popup, queue, onDismiss, onSent }) {
  const { contact, message, aiReply } = popup;
  const [text, setText] = useState('');
  const [options, setOptions] = useState([]);
  const [selOpt, setSelOpt] = useState(0);
  const [regen, setRegen] = useState(false);
  const [sending, setSending] = useState(false);

  useEffect(() => { setText(aiReply.suggested_reply || ''); setOptions(aiReply.options || []); setSelOpt(0); }, [aiReply.id]);

  const regenerate = async () => { setRegen(true); const res = await fetch(`/api/replies/${aiReply.id}/regenerate`, { method: 'POST' }); const d = await res.json().catch(() => ({})); if (d.options?.length) { setOptions(d.options); setText(d.options[0]); setSelOpt(0); } setRegen(false); };
  const send = async () => { setSending(true); const res = await fetch(`/api/replies/${aiReply.id}/send`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ approvedText: text }) }); if (!res.ok) { alert('Send failed'); setSending(false); return; } onSent(); };
  const saveDraft = async () => { await fetch(`/api/replies/${aiReply.id}/draft`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ draftText: text }) }); onDismiss(); };

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(10,22,40,0.65)', backdropFilter: 'blur(6px)', display: 'flex', alignItems: 'flex-start', justifyContent: 'flex-end', padding: 22, zIndex: 200, animation: 'fadeIn .2s' }} onClick={onDismiss}>
      <div style={{ width: 480, background: C.white, borderRadius: 12, boxShadow: '0 24px 64px rgba(0,0,0,0.25)', overflow: 'hidden', animation: 'slideUp .25s' }} onClick={e => e.stopPropagation()}>
        <div style={{ background: C.navy, padding: '12px 18px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ width: 7, height: 7, borderRadius: '50%', background: C.gold, animation: 'pulse 1.4s infinite', display: 'inline-block' }} />
            <span style={{ fontFamily: "'DM Serif Display',serif", fontSize: 14, color: C.white }}>New Message</span>
            <TagChip tag={contact.tag} />
            {!contact.category && <Chip color="#a78bfa" bg="rgba(167,139,250,0.15)" border="rgba(167,139,250,0.3)">uncategorized</Chip>}
            {message.isMultilingual && <Chip color="#60a5fa" bg="rgba(96,165,250,0.15)" border="rgba(96,165,250,0.3)">🌐 {message.originalLanguage}</Chip>}
            {queue.length > 1 && <span style={{ fontSize: 10, color: 'rgba(255,255,255,0.4)' }}>+{queue.length - 1}</span>}
          </div>
          <button onClick={onDismiss} style={{ background: 'none', border: 'none', color: 'rgba(255,255,255,0.5)', fontSize: 18, cursor: 'pointer' }}>✕</button>
        </div>
        <div style={{ padding: '12px 18px', background: C.offWhite, display: 'flex', alignItems: 'center', gap: 12 }}>
          <Avatar name={contact.name} size={40} tag={contact.tag} />
          <div><div style={{ fontWeight: 600, fontSize: 14 }}>{contact.name}</div><div style={{ fontSize: 11, color: C.textLight }}>{contact.number}</div></div>
        </div>
        {message.isMultilingual && (
          <div style={{ margin: '8px 16px 0', padding: '6px 12px', background: '#eff6ff', borderRadius: 5, fontSize: 11, color: C.blue }}>
            🌐 Original ({message.originalLanguage}): "{message.body?.split('\n')[1]?.replace('[Original', '').replace(']', '') || message.body}"
          </div>
        )}
        <div style={{ padding: 14, fontSize: 13, lineHeight: 1.7, fontStyle: 'italic', color: '#1e3a5f', borderLeft: `3px solid ${C.navy}`, margin: '12px 16px 0', background: C.offWhite, borderRadius: 4 }}>
          "{message.body?.split('\n[Original')[0] || message.body}"
        </div>
        <div style={{ padding: '14px 16px', background: C.navy }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <span style={{ fontSize: 9, fontWeight: 700, letterSpacing: 1.5, textTransform: 'uppercase', color: C.gold }}>AI Reply Options</span>
            <span style={{ fontSize: 9, color: 'rgba(255,255,255,0.3)', fontFamily: "'JetBrains Mono',monospace" }}>OpenRouter</span>
          </div>
          {options.length > 1 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginBottom: 10 }}>
              {options.map((opt, i) => (
                <button key={i} onClick={() => { setSelOpt(i); setText(opt); }} style={{ textAlign: 'left', padding: '8px 12px', border: `1px solid ${selOpt === i ? C.gold : 'rgba(255,255,255,0.1)'}`, borderRadius: 6, fontSize: 12, background: selOpt === i ? 'rgba(212,175,55,0.1)' : 'transparent', color: selOpt === i ? C.gold : 'rgba(255,255,255,0.55)', lineHeight: 1.5 }}>
                  <span style={{ fontSize: 9, fontWeight: 700, marginRight: 8, opacity: 0.5 }}>#{i + 1}</span>{opt}
                </button>
              ))}
            </div>
          )}
          <textarea value={text} onChange={e => setText(e.target.value)} rows={3} style={{ width: '100%', padding: '10px 14px', background: 'rgba(255,255,255,0.06)', color: C.white, border: '1px solid rgba(255,255,255,0.15)', borderRadius: 6, fontSize: 13, lineHeight: 1.6, resize: 'vertical', marginBottom: 10 }} />
          <div style={{ display: 'flex', gap: 7, justifyContent: 'flex-end' }}>
            <button onClick={regenerate} disabled={regen} style={{ padding: '8px 12px', border: '1px solid rgba(255,255,255,0.2)', borderRadius: 6, fontSize: 11, background: 'transparent', color: 'rgba(255,255,255,0.6)', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4 }}><span className={regen ? 'spin' : ''}>↻</span>{regen ? 'Generating…' : 'Regenerate'}</button>
            <button onClick={saveDraft} style={{ padding: '8px 12px', border: '1px solid rgba(255,255,255,0.2)', borderRadius: 6, fontSize: 11, background: 'transparent', color: 'rgba(255,255,255,0.6)', cursor: 'pointer' }}>💾 Draft</button>
            <button onClick={onDismiss} style={{ padding: '8px 12px', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 6, fontSize: 11, background: 'transparent', color: 'rgba(255,255,255,0.3)', cursor: 'pointer' }}>Dismiss</button>
            <button onClick={send} disabled={sending || !text.trim()} style={{ padding: '8px 16px', border: 'none', borderRadius: 6, fontSize: 11, fontWeight: 600, background: sending ? 'rgba(255,255,255,0.2)' : C.gold, color: C.navy, cursor: sending ? 'not-allowed' : 'pointer' }}>{sending ? 'Sending…' : '✈ Send'}</button>
          </div>
          <div style={{ marginTop: 8, fontSize: 9, color: 'rgba(255,255,255,0.2)', textAlign: 'center' }}>Dismiss closes popup — message stays on Board</div>
        </div>
      </div>
    </div>
  );
}
