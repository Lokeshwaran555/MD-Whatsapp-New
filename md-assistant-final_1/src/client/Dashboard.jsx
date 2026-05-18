import React, { useState, useEffect, useCallback, useRef } from 'react';
import { io } from 'socket.io-client';
import { createClient } from '@supabase/supabase-js';

const SUPA_URL = import.meta.env.VITE_SUPABASE_URL;
const SUPA_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;
const supabase = (SUPA_URL && SUPA_KEY) ? createClient(SUPA_URL, SUPA_KEY) : null;

// ─── Design tokens ────────────────────────────────────────────────────────────
const C = {
  navy: '#0a1628',
  navyLight: '#1a2d4a',
  navyMid: '#152238',
  blue: '#1e4fa8',
  blueLight: '#2563eb',
  accent: '#3b82f6',
  white: '#ffffff',
  offWhite: '#f8fafc',
  border: '#e2e8f0',
  borderDark: '#cbd5e1',
  text: '#0f172a',
  textMid: '#475569',
  textLight: '#94a3b8',
  green: '#10b981',
  red: '#ef4444',
  amber: '#f59e0b',
  gold: '#d4af37',
};

const CSS = `
@import url('https://fonts.googleapis.com/css2?family=DM+Sans:wght@300;400;500;600;700&family=DM+Serif+Display&family=JetBrains+Mono:wght@400;500&display=swap');
*{box-sizing:border-box;margin:0;padding:0}
body{background:${C.offWhite};font-family:'DM Sans',sans-serif;color:${C.text};-webkit-font-smoothing:antialiased}
button{font-family:inherit;cursor:pointer;transition:all .15s ease}
textarea,input{font-family:inherit;color:${C.text}}
textarea:focus,input:focus{outline:2px solid ${C.blueLight};outline-offset:-1px;border-color:${C.blueLight}!important}
::-webkit-scrollbar{width:4px}
::-webkit-scrollbar-thumb{background:${C.borderDark};border-radius:4px}
::-webkit-scrollbar-track{background:transparent}
@keyframes pulse{0%,100%{opacity:1}50%{opacity:.4}}
@keyframes spin{to{transform:rotate(360deg)}}
@keyframes slideUp{from{transform:translateY(12px);opacity:0}to{transform:translateY(0);opacity:1}}
@keyframes fadeIn{from{opacity:0}to{opacity:1}}
.spin{animation:spin 1s linear infinite;display:inline-block}
`;

// ─── Helpers ──────────────────────────────────────────────────────────────────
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

// ─── UI Components ────────────────────────────────────────────────────────────
function Avatar({ name = '?', size = 36, tag }) {
  const colors = [`#0a3d62`,`#1e3799`,`#0c2461`,`#192a56`,`#2c3e50`,`#1a237e`,`#283593`];
  const bg = colors[(name || '?').charCodeAt(0) % colors.length];
  return (
    <div style={{ position: 'relative', flexShrink: 0 }}>
      <div style={{ width: size, height: size, borderRadius: '50%', background: bg, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: "'DM Serif Display',serif", fontWeight: 400, fontSize: size * 0.4, letterSpacing: 0.5 }}>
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

function Btn({ children, onClick, disabled, variant = 'secondary', style = {} }) {
  const base = { display: 'flex', alignItems: 'center', gap: 5, padding: '8px 14px', borderRadius: 6, fontSize: 12, fontWeight: 500, border: '1px solid', cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.5 : 1, transition: 'all .15s', ...style };
  const variants = {
    primary: { background: C.navy, color: '#fff', borderColor: C.navy },
    secondary: { background: C.white, color: C.text, borderColor: C.border },
    danger: { background: '#fef2f2', color: C.red, borderColor: '#fecaca' },
    gold: { background: C.navy, color: C.gold, borderColor: C.navy },
  };
  return <button onClick={onClick} disabled={disabled} style={{ ...base, ...variants[variant] }}>{children}</button>;
}

function Card({ children, style = {} }) {
  return <div style={{ background: C.white, border: `1px solid ${C.border}`, borderRadius: 8, ...style }}>{children}</div>;
}

function SectionTitle({ children }) {
  return <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: 1.5, textTransform: 'uppercase', color: C.navy, marginBottom: 12 }}>{children}</div>;
}

const VIEWS = { BOARD: 'board', CONTACTS: 'contacts', INTELLIGENCE: 'intelligence', ANALYTICS: 'analytics', LIVE: 'live' };

// ─── App ──────────────────────────────────────────────────────────────────────
export default function App() {
  const [status, setStatus] = useState({ whatsapp: 'disconnected', qr: null });
  const [socket, setSocket] = useState(null);
  useEffect(() => {
    const s = io();
    setSocket(s);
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

// ─── QR Screen ────────────────────────────────────────────────────────────────
function QRScreen({ status }) {
  return (
    <div style={{ minHeight: '100vh', background: C.navy, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ width: 420, background: C.white, borderRadius: 16, padding: 40, boxShadow: '0 24px 80px rgba(0,0,0,0.3)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 28 }}>
          <div style={{ width: 44, height: 44, borderRadius: 10, background: C.navy, color: C.gold, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: "'DM Serif Display',serif", fontSize: 18 }}>MD</div>
          <div>
            <div style={{ fontFamily: "'DM Serif Display',serif", fontSize: 20, color: C.navy }}>MD Console</div>
            <div style={{ fontSize: 10, letterSpacing: 1.5, textTransform: 'uppercase', color: C.textLight }}>WhatsApp Intelligence</div>
          </div>
        </div>
        <div style={{ height: 1, background: C.border, marginBottom: 28 }} />
        <div style={{ fontFamily: "'DM Serif Display',serif", fontSize: 22, color: C.navy, marginBottom: 20 }}>Pair WhatsApp</div>
        {status.qr
          ? <><div style={{ background: C.offWhite, padding: 16, borderRadius: 10, display: 'flex', justifyContent: 'center', marginBottom: 16 }}><img src={status.qr} alt="QR" style={{ width: 260, height: 260 }} /></div><p style={{ fontSize: 11, color: C.textMid, lineHeight: 1.7, background: C.offWhite, padding: '12px 14px', borderRadius: 6 }}>Open WhatsApp → Settings → Linked Devices → Link a Device → Scan QR above</p></>
          : <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '40px 0', gap: 14 }}><div style={{ width: 36, height: 36, borderRadius: '50%', border: `3px solid ${C.border}`, borderTopColor: C.navy, animation: 'spin .9s linear infinite' }} /><div style={{ fontSize: 12, color: C.textMid }}>{status.whatsapp === 'disconnected' ? 'Connecting…' : 'Generating QR…'}</div></div>}
        <div style={{ marginTop: 20, paddingTop: 14, borderTop: `1px solid ${C.border}`, fontSize: 10, color: C.textLight, letterSpacing: 1, textTransform: 'uppercase' }}>Status: {status.whatsapp}</div>
      </div>
    </div>
  );
}

// ─── Dashboard Shell ──────────────────────────────────────────────────────────
function Dashboard({ socket }) {
  const [view, setView] = useState(VIEWS.BOARD);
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
      setPopupQueue(q => [...q, { contact, conversation, message, aiReply }]);
      loadPending();
      if (['VVIP', 'Important'].includes(contact.tag) && Notification.permission === 'granted') {
        new Notification(`${contact.name}`, { body: message.body, tag: contact.id });
      }
    };
    const onSync = () => { setSyncing(false); if (supabase) Promise.all([supabase.from('contacts').select('*').order('updated_at', { ascending: false }), supabase.from('conversations').select('*').order('last_message_at', { ascending: false })]).then(([{ data: c }, { data: cv }]) => { setContacts(c || []); setConversations(cv || []); }); };
    socket.on('new_message', onMsg);
    socket.on('sync_complete', onSync);
    socket.on('reply_sent', loadPending);
    socket.on('contact_created', c => setContacts(p => p.find(x => x.id === c.id) ? p : [c, ...p]));
    socket.on('contact_updated', c => setContacts(p => mergeRow(p, { eventType: 'UPDATE', new: c })));
    socket.on('conversation_updated', cv => setConversations(p => mergeRow(p, { eventType: 'UPDATE', new: cv })));
    socket.on('conversation_acknowledged', ({ conversationId }) => { setConversations(p => p.map(c => c.id === conversationId ? { ...c, status: 'done', unread_count: 0 } : c)); loadPending(); });
    return () => { socket.off('new_message', onMsg); socket.off('sync_complete', onSync); socket.off('reply_sent', loadPending); socket.off('contact_created'); socket.off('contact_updated'); socket.off('conversation_updated'); socket.off('conversation_acknowledged'); };
  }, [socket, loadPending]);

  useEffect(() => { if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission(); }, []);

  const setCategory = useCallback(async (id, cat) => { setContacts(p => p.map(c => c.id === id ? { ...c, category: cat } : c)); await fetch(`/api/contacts/${id}/category`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ category: cat }) }); }, []);
  const updateContact = useCallback(async (id, fields) => { setContacts(p => p.map(c => c.id === id ? { ...c, ...fields } : c)); await fetch(`/api/contacts/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(fields) }); }, []);
  const selectModel = async (modelId) => { await fetch('/api/models/select', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ modelId }) }); setActiveModelState(modelId); setShowModelPicker(false); };

  const boardStats = { total: pending.length, vvip: pending.filter(r => r.conversations?.contacts?.tag === 'VVIP').length, important: pending.filter(r => r.conversations?.contacts?.tag === 'Important').length, normal: pending.filter(r => r.conversations?.contacts?.tag === 'Normal').length, uncat: pending.filter(r => !r.conversations?.contacts?.category).length, drafted: pending.filter(r => r.status === 'drafted').length };
  const hStats = { pending: pending.length, uncat: contacts.filter(c => !c.category).length, official: contacts.filter(c => c.category === 'official').length, vvip: contacts.filter(c => c.tag === 'VVIP' && c.category !== 'personal').length };
  const activeModelInfo = models.find(m => m.id === activeModel);

  return (
    <div style={{ minHeight: '100vh', background: C.offWhite, display: 'flex', flexDirection: 'column' }}>
      {/* Header */}
      <header style={{ background: C.navy, padding: '0 24px', display: 'flex', alignItems: 'center', gap: 12, height: 58, position: 'sticky', top: 0, zIndex: 100 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginRight: 8 }}>
          <div style={{ width: 32, height: 32, borderRadius: 7, background: C.gold, color: C.navy, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: "'DM Serif Display',serif", fontSize: 13, fontWeight: 700 }}>MD</div>
          <div style={{ fontFamily: "'DM Serif Display',serif", fontSize: 16, color: C.white }}>Console</div>
        </div>

        <div style={{ width: 1, height: 24, background: 'rgba(255,255,255,0.15)', margin: '0 4px' }} />

        {[{ id: VIEWS.BOARD, label: 'Board', badge: boardStats.total }, { id: VIEWS.CONTACTS, label: 'Contacts' }, { id: VIEWS.INTELLIGENCE, label: 'Intelligence' }, { id: VIEWS.ANALYTICS, label: 'Analytics' }, { id: VIEWS.LIVE, label: 'Live' }].map(tab => (
          <button key={tab.id} onClick={() => setView(tab.id)} style={{ position: 'relative', padding: '6px 14px', borderRadius: 6, border: 'none', fontSize: 12, fontWeight: 500, cursor: 'pointer', background: view === tab.id ? 'rgba(255,255,255,0.15)' : 'transparent', color: view === tab.id ? C.white : 'rgba(255,255,255,0.55)' }}>
            {tab.label}
            {tab.badge > 0 && <span style={{ position: 'absolute', top: -4, right: -4, background: C.red, color: '#fff', borderRadius: '50%', width: 16, height: 16, fontSize: 9, display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, border: '2px solid ' + C.navy }}>{tab.badge}</span>}
          </button>
        ))}

        <div style={{ flex: 1 }} />

        {/* Model picker */}
        <div style={{ position: 'relative' }}>
          <button onClick={() => setShowModelPicker(!showModelPicker)} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '5px 12px', borderRadius: 6, border: '1px solid rgba(255,255,255,0.2)', background: 'transparent', color: activeModelInfo?.tier === 'paid' ? C.gold : '#86efac', fontSize: 11, fontWeight: 500 }}>
            <span>⚡</span>{activeModelInfo?.label || 'Select AI'}<span style={{ fontSize: 8, opacity: 0.6 }}>▾</span>
          </button>
          {showModelPicker && (
            <div style={{ position: 'absolute', top: '110%', right: 0, background: C.white, border: `1px solid ${C.border}`, borderRadius: 10, boxShadow: '0 12px 32px rgba(0,0,0,0.15)', zIndex: 200, minWidth: 300, overflow: 'hidden' }}>
              <div style={{ padding: '8px 14px', background: C.offWhite, borderBottom: `1px solid ${C.border}`, fontSize: 9, fontWeight: 700, letterSpacing: 1.5, textTransform: 'uppercase', color: C.textMid }}>Free Models</div>
              {models.filter(m => m.tier === 'free').map(m => (
                <button key={m.id} onClick={() => selectModel(m.id)} style={{ width: '100%', textAlign: 'left', padding: '10px 14px', border: 'none', background: activeModel === m.id ? '#f0fdf4' : C.white, borderLeft: activeModel === m.id ? `3px solid ${C.green}` : '3px solid transparent', cursor: 'pointer' }}>
                  <div style={{ fontSize: 12, fontWeight: 600, color: C.text }}>{m.label}{activeModel === m.id && ' ✓'}</div>
                  <div style={{ fontSize: 10, color: C.textLight, marginTop: 1 }}>{m.note}</div>
                </button>
              ))}
              <div style={{ padding: '8px 14px', background: C.offWhite, borderTop: `1px solid ${C.border}`, borderBottom: `1px solid ${C.border}`, fontSize: 9, fontWeight: 700, letterSpacing: 1.5, textTransform: 'uppercase', color: C.textMid }}>Paid Models (OpenRouter credits)</div>
              {models.filter(m => m.tier === 'paid').map(m => (
                <button key={m.id} onClick={() => selectModel(m.id)} style={{ width: '100%', textAlign: 'left', padding: '10px 14px', border: 'none', background: activeModel === m.id ? '#fffbeb' : C.white, borderLeft: activeModel === m.id ? `3px solid ${C.gold}` : '3px solid transparent', cursor: 'pointer' }}>
                  <div style={{ fontSize: 12, fontWeight: 600, color: C.text }}>{m.label}{activeModel === m.id && ' ✓'}</div>
                  <div style={{ fontSize: 10, color: C.textLight, marginTop: 1 }}>{m.note}</div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Status */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '4px 12px', background: 'rgba(16,185,129,0.15)', borderRadius: 20, border: '1px solid rgba(16,185,129,0.3)' }}>
          <span style={{ width: 6, height: 6, borderRadius: '50%', background: C.green, animation: 'pulse 2s infinite', display: 'inline-block' }} />
          <span style={{ fontSize: 11, color: '#86efac', fontWeight: 500 }}>Connected</span>
        </div>

        <button onClick={async () => { setSyncing(true); await fetch('/api/sync', { method: 'POST' }); }} style={{ padding: '5px 12px', borderRadius: 6, border: '1px solid rgba(255,255,255,0.2)', background: 'transparent', color: 'rgba(255,255,255,0.6)', fontSize: 11 }}>
          <span className={syncing ? 'spin' : ''}>↻</span>
        </button>

        {/* Stats */}
        {[{ l: 'Pending', v: hStats.pending, c: hStats.pending > 0 ? C.red : '#86efac' }, { l: 'Uncat', v: hStats.uncat, c: '#a78bfa' }, { l: 'Official', v: hStats.official, c: '#60a5fa' }, { l: 'VVIP', v: hStats.vvip, c: C.gold }].map(({ l, v, c }) => (
          <div key={l} style={{ textAlign: 'center', paddingLeft: 12, borderLeft: '1px solid rgba(255,255,255,0.1)' }}>
            <div style={{ fontSize: 16, fontWeight: 700, color: c, fontFamily: "'DM Serif Display',serif" }}>{v}</div>
            <div style={{ fontSize: 8, color: 'rgba(255,255,255,0.35)', letterSpacing: 1, textTransform: 'uppercase' }}>{l}</div>
          </div>
        ))}
      </header>

      {/* Views */}
      <div style={{ flex: 1, padding: '20px 24px' }}>
        {view === VIEWS.BOARD && <BoardView pending={pending} boardStats={boardStats} onReload={loadPending} />}
        {view === VIEWS.CONTACTS && <ContactsView contacts={contacts} conversations={conversations} onSetCategory={setCategory} onUpdateContact={updateContact} />}
        {view === VIEWS.INTELLIGENCE && <IntelligenceView contacts={contacts} />}
        {view === VIEWS.ANALYTICS && <AnalyticsView contacts={contacts} conversations={conversations} />}
        {view === VIEWS.LIVE && <LiveView pending={pending} boardStats={boardStats} onReload={loadPending} />}
      </div>

      {popup && <MsgPopup popup={popup} queue={popupQueue} onDismiss={() => setPopupQueue(q => q.slice(1))} onSent={() => { setPopupQueue(q => q.slice(1)); loadPending(); }} />}
    </div>
  );
}

// ─── BOARD VIEW ───────────────────────────────────────────────────────────────
function BoardView({ pending, boardStats, onReload }) {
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
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 20 }}>
        <div>
          <h1 style={{ fontFamily: "'DM Serif Display',serif", fontSize: 22, color: C.navy }}>Unacknowledged</h1>
          <p style={{ fontSize: 12, color: C.textMid, marginTop: 2 }}>Messages awaiting MD response</p>
        </div>
        <div style={{ display: 'flex', gap: 6, marginLeft: 16, flexWrap: 'wrap' }}>
          {[
            { id: 'all', label: 'All', count: boardStats.total, color: C.navy },
            { id: 'vvip', label: '★ VVIP', count: boardStats.vvip, color: '#92400e' },
            { id: 'important', label: 'Important', count: boardStats.important, color: '#c2410c' },
            { id: 'normal', label: 'Normal', count: boardStats.normal, color: C.blue },
            { id: 'uncat', label: 'Uncat.', count: boardStats.uncat, color: '#7c3aed' },
            { id: 'drafted', label: 'Drafts', count: boardStats.drafted, color: C.textMid },
          ].map(({ id, label, count, color }) => (
            <button key={id} onClick={() => setFilter(id)} style={{ padding: '5px 12px', borderRadius: 20, border: `1px solid ${filter === id ? color : C.border}`, fontSize: 11, fontWeight: 500, background: filter === id ? color : C.white, color: filter === id ? '#fff' : C.textMid, cursor: 'pointer' }}>
              {label} <span style={{ opacity: 0.7 }}>{count}</span>
            </button>
          ))}
        </div>
        <button onClick={onReload} style={{ marginLeft: 'auto', padding: '7px 14px', borderRadius: 6, border: `1px solid ${C.border}`, background: C.white, color: C.textMid, fontSize: 11 }}>↻ Refresh</button>
      </div>

      {filtered.length === 0
        ? <Card style={{ padding: '60px 24px', textAlign: 'center' }}><div style={{ fontSize: 40, marginBottom: 12 }}>✓</div><div style={{ fontFamily: "'DM Serif Display',serif", fontSize: 20, color: C.navy }}>All clear</div><div style={{ fontSize: 13, color: C.textLight, marginTop: 6 }}>No pending replies in this category</div></Card>
        : <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>{filtered.map(r => <BoardCard key={r.id} reply={r} onReload={onReload} />)}</div>
      }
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
  const borderColor = { VVIP: C.gold, Important: '#f97316', Normal: C.blue }[contact.tag] || '#8b5cf6';

  const regenerate = async () => {
    setRegen(true);
    const res = await fetch(`/api/replies/${reply.id}/regenerate`, { method: 'POST' });
    const d = await res.json().catch(() => ({}));
    if (d.options?.length) { setOptions(d.options); setText(d.options[0]); setSelOpt(0); }
    setRegen(false);
  };

  const send = async () => {
    setSending(true);
    const res = await fetch(`/api/replies/${reply.id}/send`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ approvedText: text }) });
    if (!res.ok) { alert('Send failed'); setSending(false); return; }
    onReload();
  };

  const saveDraft = async () => { await fetch(`/api/replies/${reply.id}/draft`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ draftText: text }) }); onReload(); };
  const dismiss = async () => { if (!window.confirm('Remove from board?')) return; await fetch(`/api/replies/${reply.id}/dismiss-board`, { method: 'POST' }); onReload(); };

  return (
    <Card style={{ borderLeft: `3px solid ${borderColor}`, padding: 20, animation: 'slideUp .2s ease-out' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14 }}>
        <Avatar name={contact.name} size={40} tag={contact.tag} />
        <div style={{ flex: 1 }}>
          <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 4 }}>
            <span style={{ fontWeight: 600, fontSize: 15, color: C.text }}>{contact.name}</span>
            <TagChip tag={contact.tag} />
            {isDraft && <Chip color="#92400e" bg="#fffbeb" border="#fde68a">DRAFT</Chip>}
            {!contact.category && <Chip color="#7c3aed" bg="#f5f3ff" border="#ddd6fe">UNCATEGORIZED</Chip>}
          </div>
          <div style={{ fontSize: 11, color: C.textLight, marginTop: 3, fontFamily: "'JetBrains Mono',monospace" }}>
            {[contact.designation, contact.company].filter(Boolean).join(' · ') || contact.number} · {fmtTime(reply.created_at)}
          </div>
        </div>
      </div>

      <div style={{ padding: '12px 16px', background: C.offWhite, borderLeft: `3px solid ${C.navy}`, borderRadius: 4, fontSize: 13, fontStyle: 'italic', color: C.navyMid, marginBottom: 16, lineHeight: 1.6 }}>
        "{reply.conversations?.last_message_preview || '…'}"
      </div>

      {options.length > 0 && (
        <div style={{ marginBottom: 14 }}>
          <div style={{ fontSize: 9, fontWeight: 700, letterSpacing: 1.5, textTransform: 'uppercase', color: C.textLight, marginBottom: 8 }}>AI Reply Options — Click to select</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {options.map((opt, i) => (
              <button key={i} onClick={() => { setSelOpt(i); setText(opt); }}
                style={{ textAlign: 'left', padding: '10px 14px', border: `1.5px solid ${selOpt === i ? C.navy : C.border}`, borderRadius: 6, fontSize: 13, background: selOpt === i ? C.offWhite : C.white, color: C.text, cursor: 'pointer', lineHeight: 1.6 }}>
                <span style={{ fontSize: 9, fontWeight: 700, color: C.textLight, marginRight: 8 }}>#{i + 1}</span>{opt}
              </button>
            ))}
          </div>
        </div>
      )}

      <div style={{ marginBottom: 14 }}>
        <div style={{ fontSize: 9, fontWeight: 700, letterSpacing: 1.5, textTransform: 'uppercase', color: C.textLight, marginBottom: 6 }}>
          {options.length > 0 ? 'Edit before sending' : 'Suggested reply'}
        </div>
        <textarea value={text} onChange={e => setText(e.target.value)} rows={3}
          style={{ width: '100%', padding: '10px 14px', border: `1px solid ${C.border}`, borderRadius: 6, fontSize: 13, lineHeight: 1.6, resize: 'vertical', background: C.white }} />
      </div>

      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
        <Btn onClick={dismiss} variant="danger" style={{ fontSize: 11 }}>✕ Remove</Btn>
        <Btn onClick={regenerate} disabled={regen} variant="secondary" style={{ fontSize: 11 }}><span className={regen ? 'spin' : ''}>↻</span>{regen ? 'Generating…' : 'Regenerate'}</Btn>
        <Btn onClick={saveDraft} variant="secondary" style={{ fontSize: 11 }}>💾 Draft</Btn>
        <Btn onClick={send} disabled={sending || !text.trim()} variant="primary" style={{ fontSize: 11, fontWeight: 600 }}>{sending ? 'Sending…' : '✈ Approve & Send'}</Btn>
      </div>
    </Card>
  );
}

// ─── CONTACTS VIEW ────────────────────────────────────────────────────────────
function ContactsView({ contacts, conversations, onSetCategory, onUpdateContact }) {
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [showPwModal, setShowPwModal] = useState(false);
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
    const ch = supabase.channel(`msgs-${selectedId}`).on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `contact_id=eq.${selectedId}` }, p => setMessages(prev => [p.new, ...prev])).subscribe();
    return () => supabase.removeChannel(ch);
  }, [selectedId]);

  const stats = { all: conversations.length, official: contacts.filter(c => c.category === 'official').length, personal: contacts.filter(c => c.category === 'personal').length, uncat: contacts.filter(c => !c.category).length, pending: conversations.filter(c => c.status === 'pending' && contacts.find(x => x.id === c.contact_id)?.category !== 'personal').length };
  const allRows = conversations.map(c => ({ ...c, contact: contacts.find(x => x.id === c.contact_id) })).filter(c => c.contact).filter(c => { if (filter === 'official') return c.contact.category === 'official'; if (filter === 'personal') return c.contact.category === 'personal'; if (filter === 'uncategorized') return !c.contact.category; if (filter === 'vvip') return c.contact.tag === 'VVIP'; if (filter === 'important') return c.contact.tag === 'Important'; if (filter === 'pending') return c.status === 'pending' && c.contact.category !== 'personal'; if (filter === 'done') return c.status === 'done'; return true; }).filter(c => !search || (c.contact.name || '').toLowerCase().includes(search.toLowerCase()) || (c.contact.number || '').includes(search) || (c.contact.company || '').toLowerCase().includes(search.toLowerCase())).sort((a, b) => new Date(b.last_message_at || 0) - new Date(a.last_message_at || 0));
  const selected = contacts.find(c => c.id === selectedId);

  const handlePersonalClick = () => { if (personalUnlocked) { setFilter('personal'); return; } setShowPwModal(true); };
  const submitPw = async () => { const res = await fetch('/api/auth/personal', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: pw }) }); if (res.ok) { setPersonalUnlocked(true); setFilter('personal'); setShowPwModal(false); setPw(''); setPwErr(''); } else { setPwErr('Incorrect password'); } };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: 'calc(100vh - 98px)', gap: 12 }}>
      {showPwModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 300, animation: 'fadeIn .15s' }} onClick={() => setShowPwModal(false)}>
          <Card style={{ width: 340, padding: 28 }} onClick={e => e.stopPropagation()}>
            <div style={{ fontFamily: "'DM Serif Display',serif", fontSize: 20, color: C.navy, marginBottom: 6 }}>🔒 Personal Chats</div>
            <div style={{ fontSize: 12, color: C.textMid, marginBottom: 18 }}>Enter password to view personal contacts</div>
            <input type="password" placeholder="Password" value={pw} onChange={e => setPw(e.target.value)} onKeyDown={e => e.key === 'Enter' && submitPw()} style={{ width: '100%', padding: '10px 14px', border: `1px solid ${C.border}`, borderRadius: 6, fontSize: 14, marginBottom: 8 }} autoFocus />
            {pwErr && <div style={{ fontSize: 11, color: C.red, marginBottom: 8 }}>{pwErr}</div>}
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <Btn onClick={() => setShowPwModal(false)} variant="secondary">Cancel</Btn>
              <Btn onClick={submitPw} variant="primary">Unlock</Btn>
            </div>
          </Card>
        </div>
      )}

      <Card style={{ padding: '10px 16px', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
        {[{ id: 'all', label: `All (${stats.all})` }, { id: 'uncategorized', label: `Uncat. (${stats.uncat})` }, { id: 'official', label: `Official (${stats.official})` }, { id: 'vvip', label: 'VVIP' }, { id: 'important', label: 'Important' }, { id: 'pending', label: `Pending (${stats.pending})` }, { id: 'done', label: 'Done' }].map(f => (
          <button key={f.id} onClick={() => setFilter(f.id)} style={{ padding: '5px 12px', borderRadius: 5, border: '1px solid', fontSize: 11, fontWeight: 500, background: filter === f.id ? C.navy : 'transparent', color: filter === f.id ? '#fff' : C.textMid, borderColor: filter === f.id ? C.navy : 'transparent' }}>{f.label}</button>
        ))}
        <button onClick={handlePersonalClick} style={{ padding: '5px 12px', borderRadius: 5, border: `1px solid ${filter === 'personal' ? '#e11d48' : '#fecdd3'}`, fontSize: 11, fontWeight: 500, background: filter === 'personal' ? '#e11d48' : '#fff1f2', color: filter === 'personal' ? '#fff' : '#e11d48' }}>
          {personalUnlocked ? '🔓' : '🔒'} Personal ({stats.personal})
        </button>
        <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8, background: C.offWhite, border: `1px solid ${C.border}`, borderRadius: 6, padding: '6px 12px' }}>
          <span style={{ fontSize: 13, color: C.textLight }}>🔍</span>
          <input placeholder="Search contacts…" value={search} onChange={e => setSearch(e.target.value)} style={{ border: 'none', background: 'transparent', fontSize: 12, width: 180 }} />
        </div>
      </Card>

      <div style={{ flex: 1, display: 'grid', gridTemplateColumns: '340px 1fr', gap: 12, minHeight: 0 }}>
        <Card style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
          <div style={{ padding: '10px 16px', borderBottom: `1px solid ${C.border}`, fontSize: 9, fontWeight: 700, letterSpacing: 1.5, textTransform: 'uppercase', color: C.textLight }}>Contacts · {allRows.length}</div>
          <div style={{ flex: 1, overflowY: 'auto' }}>
            {allRows.length === 0 && <div style={{ padding: 24, textAlign: 'center', color: C.textLight, fontSize: 12 }}>No contacts match.</div>}
            {allRows.map(c => {
              const isActive = c.contact.id === selectedId;
              const isPersonal = c.contact.category === 'personal';
              return (
                <div key={c.contact.id} onClick={() => setSelectedId(c.contact.id)} style={{ display: 'flex', alignItems: 'flex-start', gap: 10, padding: '12px 16px', borderBottom: `1px solid ${C.border}`, cursor: 'pointer', background: isActive ? C.offWhite : C.white, borderLeft: isActive ? `3px solid ${C.navy}` : '3px solid transparent' }}>
                  <Avatar name={c.contact.name} size={36} tag={c.contact.tag} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center' }}><span style={{ fontWeight: 600, fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.contact.name || c.contact.number}</span><TagChip tag={c.contact.tag} /></div>
                    <div style={{ fontSize: 10, color: C.textLight, marginTop: 2, fontFamily: "'JetBrains Mono',monospace" }}>{c.contact.number} · {fmtTime(c.last_message_at)}</div>
                    {c.last_message_preview && <div style={{ fontSize: 11, color: C.textMid, marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.last_message_preview}</div>}
                    <div style={{ display: 'flex', gap: 4, marginTop: 3, flexWrap: 'wrap' }}>
                      {!c.contact.category && <Chip color="#7c3aed" bg="#f5f3ff" border="#ddd6fe">needs categorizing</Chip>}
                      {c.contact.category === 'official' && <Chip color="#166534" bg="#f0fdf4" border="#bbf7d0">official</Chip>}
                      {isPersonal && <Chip color="#9f1239" bg="#fff1f2" border="#fecdd3">personal</Chip>}
                      {c.status === 'pending' && !isPersonal && <Chip color="#92400e" bg="#fffbeb" border="#fde68a">pending reply</Chip>}
                    </div>
                  </div>
                  {c.unread_count > 0 && <div style={{ minWidth: 20, height: 20, borderRadius: 10, background: C.navy, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, fontWeight: 700, flexShrink: 0 }}>{c.unread_count}</div>}
                </div>
              );
            })}
          </div>
        </Card>
        <Card style={{ overflow: 'auto', padding: 22 }}>
          {selected ? <ContactDetail contact={selected} threadMsgs={[...messages].reverse()} loadingMsgs={loadingMsgs} onSetCategory={onSetCategory} onUpdateContact={onUpdateContact} /> : <div style={{ height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: C.textLight, fontSize: 13 }}>Select a contact to view details</div>}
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
  const [recording, setRecording] = useState(false);
  const mediaRef = useRef(null);

  useEffect(() => { setForm({ designation: contact.designation || '', company: contact.company || '', region: contact.region || '', preferred_form: contact.preferred_form || '', bio: contact.bio || '', notes: contact.notes || '' }); setEditing(false); setBrief(''); }, [contact.id]);

  const saveAll = async () => { const u = {}; for (const [k, v] of Object.entries(form)) { if (v !== (contact[k] || '')) u[k] = v; } if (Object.keys(u).length) await onUpdateContact(contact.id, u); setEditing(false); };

  const loadBrief = async () => { setBriefLoading(true); setBrief(''); const res = await fetch(`/api/contacts/${contact.id}/brief`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) }); const d = await res.json().catch(() => ({})); setBrief(d.brief || ''); setBriefLoading(false); };

  const startVoiceNote = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      const chunks = [];
      recorder.ondataavailable = e => chunks.push(e.data);
      recorder.onstop = async () => {
        stream.getTracks().forEach(t => t.stop());
        const blob = new Blob(chunks, { type: 'audio/webm' });
        const formData = new FormData();
        formData.append('audio', blob, 'note.webm');
        // Simple: use text prompt for now
        const text = prompt('Voice recorded. Type the transcription manually for now, or wait for server-side processing:');
        if (text) setForm(f => ({ ...f, notes: f.notes + (f.notes ? '\n' : '') + text }));
      };
      mediaRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch { alert('Microphone access denied'); }
  };

  const stopVoiceNote = () => { if (mediaRef.current) { mediaRef.current.stop(); mediaRef.current = null; } setRecording(false); };

  return (
    <>
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, paddingBottom: 18, borderBottom: `1px solid ${C.border}`, marginBottom: 18 }}>
        <Avatar name={contact.name} size={52} tag={contact.tag} />
        <div style={{ flex: 1 }}>
          <div style={{ fontFamily: "'DM Serif Display',serif", fontSize: 22, color: C.navy, display: 'flex', alignItems: 'center' }}>{contact.name}<TagChip tag={contact.tag} /></div>
          <div style={{ fontSize: 11, color: C.textMid, marginTop: 4, fontFamily: "'JetBrains Mono',monospace" }}>
            {contact.number}{contact.company && ` · ${contact.designation || ''} @ ${contact.company}`}{contact.region && ` · ${contact.region}`}
          </div>
        </div>
        <Btn onClick={() => setEditing(!editing)} variant={editing ? 'primary' : 'secondary'} style={{ fontSize: 11 }}>{editing ? 'Cancel' : 'Edit'}</Btn>
      </div>

      {editing && (
        <Card style={{ padding: 16, marginBottom: 16, background: C.offWhite }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 10 }}>
            {[['designation', 'Role'], ['company', 'Company'], ['region', 'Region'], ['preferred_form', 'Address as']].map(([k, label]) => (
              <div key={k}><div style={{ fontSize: 9, textTransform: 'uppercase', letterSpacing: 1, color: C.textLight, marginBottom: 4 }}>{label}</div><input value={form[k]} onChange={e => setForm(f => ({ ...f, [k]: e.target.value }))} style={{ width: '100%', padding: '7px 10px', border: `1px solid ${C.border}`, borderRadius: 5, fontSize: 12 }} /></div>
            ))}
          </div>
          {[['bio', 'Background'], ['notes', 'Private notes']].map(([k, label]) => (
            <div key={k} style={{ marginBottom: 10 }}>
              <div style={{ fontSize: 9, textTransform: 'uppercase', letterSpacing: 1, color: C.textLight, marginBottom: 4 }}>{label}</div>
              <textarea value={form[k]} onChange={e => setForm(f => ({ ...f, [k]: e.target.value }))} rows={2} style={{ width: '100%', padding: '7px 10px', border: `1px solid ${C.border}`, borderRadius: 5, fontSize: 12, resize: 'vertical' }} />
            </div>
          ))}
          <Btn onClick={saveAll} variant="primary" style={{ fontSize: 11 }}>✓ Save</Btn>
        </Card>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 16 }}>
        <Card style={{ padding: 14 }}>
          <SectionTitle>Category</SectionTitle>
          <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
            {[['official', '💼 Official', contact.category === 'official', C.navy, '#fff'], ['personal', '❤️ Personal', contact.category === 'personal', '#e11d48', '#fff']].map(([cat, label, active, bg, fg]) => (
              <button key={cat} onClick={() => onSetCategory(contact.id, cat)} style={{ padding: '7px 14px', borderRadius: 5, border: `1px solid ${active ? bg : C.border}`, fontSize: 12, fontWeight: 500, background: active ? bg : C.white, color: active ? fg : C.textMid }}>{label}</button>
            ))}
            <button onClick={() => onSetCategory(contact.id, null)} style={{ padding: '7px 10px', borderRadius: 5, border: `1px solid ${C.border}`, background: C.white, color: C.textLight, fontSize: 12 }}>✕</button>
          </div>
          <div style={{ fontSize: 11, color: C.textMid }}>
            {!contact.category && '⚠ Pick a category to activate AI suggestions'}
            {contact.category === 'official' && '✓ Official — AI suggestions active'}
            {contact.category === 'personal' && '🔕 Personal — messages logged silently'}
          </div>
        </Card>
        {contact.category === 'official' && (
          <Card style={{ padding: 14 }}>
            <SectionTitle>Priority</SectionTitle>
            <div style={{ display: 'flex', gap: 8 }}>
              {['VVIP', 'Important', 'Normal'].map(t => (
                <button key={t} onClick={() => onUpdateContact(contact.id, { tag: t })} style={{ padding: '7px 14px', borderRadius: 5, border: `1px solid ${contact.tag === t ? C.navy : C.border}`, fontSize: 12, fontWeight: 500, background: contact.tag === t ? C.navy : C.white, color: contact.tag === t ? '#fff' : C.textMid }}>{t}</button>
              ))}
            </div>
          </Card>
        )}
      </div>

      {/* AI Brief */}
      <Card style={{ padding: 16, marginBottom: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
          <SectionTitle>AI Intelligence Brief</SectionTitle>
          <Btn onClick={loadBrief} disabled={briefLoading} variant="primary" style={{ fontSize: 10, padding: '5px 12px' }}><span className={briefLoading ? 'spin' : ''}>✦</span>{briefLoading ? 'Generating…' : 'Generate Brief'}</Btn>
        </div>
        {brief ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {brief.split('\n').filter(l => l.trim()).map((line, i) => (
              <div key={i} style={{ display: 'flex', gap: 8, fontSize: 13, lineHeight: 1.6, color: C.text }}>
                <span style={{ color: C.navy, fontWeight: 700, flexShrink: 0 }}>•</span>
                <span>{line.replace(/^[•\-]\s*/, '')}</span>
              </div>
            ))}
          </div>
        ) : (
          <div style={{ fontSize: 12, color: C.textLight, fontStyle: 'italic' }}>Click Generate Brief for an AI intelligence summary of this contact.</div>
        )}
      </Card>

      {/* Notes with voice */}
      <Card style={{ padding: 16, marginBottom: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
          <SectionTitle>Private Notes</SectionTitle>
          <div style={{ display: 'flex', gap: 6 }}>
            <button onClick={recording ? stopVoiceNote : startVoiceNote} style={{ padding: '4px 10px', borderRadius: 5, border: `1px solid ${recording ? C.red : C.border}`, background: recording ? '#fef2f2' : C.white, color: recording ? C.red : C.textMid, fontSize: 11 }}>
              {recording ? '⏹ Stop' : '🎤 Record'}
            </button>
            <Btn onClick={() => onUpdateContact(contact.id, { notes: form.notes })} variant="primary" style={{ fontSize: 10, padding: '4px 10px' }}>Save</Btn>
          </div>
        </div>
        <textarea value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} rows={3} placeholder="Add private notes about this contact…" style={{ width: '100%', padding: '10px 12px', border: `1px solid ${C.border}`, borderRadius: 5, fontSize: 13, resize: 'vertical', lineHeight: 1.6 }} />
      </Card>

      {/* Thread */}
      <div>
        <SectionTitle>Message Thread (last 90 days)</SectionTitle>
        {loadingMsgs ? <div style={{ textAlign: 'center', padding: 20, color: C.textLight, fontSize: 12 }}>Loading…</div>
          : threadMsgs.length === 0 ? <div style={{ textAlign: 'center', padding: 20, color: C.textLight, fontSize: 12, fontStyle: 'italic' }}>No messages yet. New messages will appear here as they arrive.</div>
          : <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {threadMsgs.map(m => (
              <div key={m.id} style={{ maxWidth: '78%', padding: '10px 14px', background: m.direction === 'incoming' ? C.offWhite : C.navy, color: m.direction === 'incoming' ? C.text : '#fff', borderRadius: m.direction === 'incoming' ? '12px 12px 12px 2px' : '12px 12px 2px 12px', fontSize: 13, lineHeight: 1.5, marginLeft: m.direction === 'outgoing' ? 'auto' : 0, border: `1px solid ${m.direction === 'incoming' ? C.border : 'transparent'}` }}>
                {m.body}
                <div style={{ fontSize: 9, opacity: 0.4, marginTop: 4, textAlign: m.direction === 'outgoing' ? 'right' : 'left' }}>{fmtTime(m.timestamp)}</div>
              </div>
            ))}
          </div>}
      </div>
    </>
  );
}

// ─── INTELLIGENCE VIEW ────────────────────────────────────────────────────────
function IntelligenceView({ contacts }) {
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

  const vvips = contacts.filter(c => c.tag === 'VVIP' || c.tag === 'Important');
  const filtered = search.trim() ? vvips.filter(c => [c.name, c.company, c.region, c.designation, c.number].some(f => f?.toLowerCase().includes(search.toLowerCase()))) : vvips;

  const selectContact = (c) => { setSelected(c); setProfile(''); setWebResults([]); setReplyOptions([]); setWebQuery(`${c.name} ${c.company || ''} ${c.region || ''} real estate Dubai`); };

  const searchWeb = async () => {
    if (!webQuery.trim()) return;
    setWebLoading(true); setWebResults([]);
    const res = await fetch('/api/search/person', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query: webQuery }) });
    const d = await res.json().catch(() => ({}));
    setWebResults(d.results || []); setWebLoading(false);
  };

  const generateProfile = async () => {
    if (!selected) return;
    setProfileLoading(true); setProfile('');
    const res = await fetch(`/api/contacts/${selected.id}/intelligence`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ webResults }) });
    const d = await res.json().catch(() => ({}));
    setProfile(d.profile || ''); setProfileLoading(false);
  };

  const generateReplies = async () => {
    if (!selected) return;
    setReplyLoading(true);
    const res = await fetch(`/api/contacts/${selected.id}/reply-options`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ context: profile, webResults }) });
    const d = await res.json().catch(() => ({}));
    setReplyOptions(d.options || []); setReplyLoading(false);
  };

  const downloadPDF = async () => {
    if (!selected) return;
    setPdfLoading(true);
    const res = await fetch(`/api/contacts/${selected.id}/pdf`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ profile, webResults }) });
    if (res.ok) {
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = `${(selected.name || 'contact').replace(/\s+/g, '_')}_Intelligence_Brief.pdf`;
      a.click(); URL.revokeObjectURL(url);
    } else { alert('PDF generation failed'); }
    setPdfLoading(false);
  };

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '300px 1fr', gap: 16, height: 'calc(100vh - 98px)' }}>
      {/* Left */}
      <Card style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <div style={{ padding: '14px 16px', borderBottom: `1px solid ${C.border}` }}>
          <div style={{ fontFamily: "'DM Serif Display',serif", fontSize: 16, color: C.navy, marginBottom: 10 }}>Intelligence</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: C.offWhite, border: `1px solid ${C.border}`, borderRadius: 6, padding: '7px 12px' }}>
            <span style={{ color: C.textLight }}>🔍</span>
            <input placeholder="Search VVIP contacts…" value={search} onChange={e => setSearch(e.target.value)} style={{ border: 'none', background: 'transparent', flex: 1, fontSize: 12 }} />
          </div>
        </div>
        <div style={{ flex: 1, overflowY: 'auto' }}>
          {filtered.length === 0 && <div style={{ padding: 20, textAlign: 'center', color: C.textLight, fontSize: 12 }}>No VVIP/Important contacts. Mark contacts in Contacts tab.</div>}
          {filtered.map(c => (
            <div key={c.id} onClick={() => selectContact(c)} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 16px', borderBottom: `1px solid ${C.border}`, cursor: 'pointer', background: selected?.id === c.id ? C.offWhite : C.white, borderLeft: selected?.id === c.id ? `3px solid ${C.navy}` : '3px solid transparent' }}>
              <Avatar name={c.name} size={36} tag={c.tag} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center' }}><span style={{ fontWeight: 600, fontSize: 13 }}>{c.name}</span><TagChip tag={c.tag} /></div>
                <div style={{ fontSize: 11, color: C.textLight, marginTop: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{[c.designation, c.company, c.region].filter(Boolean).join(' · ') || c.number}</div>
              </div>
            </div>
          ))}
        </div>
      </Card>

      {/* Right */}
      <div style={{ overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
        {selected ? (
          <>
            {/* Header */}
            <Card style={{ padding: 20 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                <Avatar name={selected.name} size={56} tag={selected.tag} />
                <div style={{ flex: 1 }}>
                  <div style={{ fontFamily: "'DM Serif Display',serif", fontSize: 22, color: C.navy, display: 'flex', alignItems: 'center' }}>{selected.name}<TagChip tag={selected.tag} /></div>
                  <div style={{ fontSize: 12, color: C.textMid, marginTop: 4 }}>{[selected.designation, selected.company, selected.region].filter(Boolean).join(' · ')}</div>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <Btn onClick={generateProfile} disabled={profileLoading} variant="primary" style={{ fontSize: 11 }}><span className={profileLoading ? 'spin' : ''}>✦</span>{profileLoading ? 'Generating…' : 'Generate Profile'}</Btn>
                  <Btn onClick={downloadPDF} disabled={pdfLoading || !profile} variant="secondary" style={{ fontSize: 11 }}>📄 {pdfLoading ? 'Generating PDF…' : 'Download PDF'}</Btn>
                </div>
              </div>
            </Card>

            {/* Web Search */}
            <Card style={{ padding: 16 }}>
              <SectionTitle>🌐 Web Research (Apify)</SectionTitle>
              <div style={{ display: 'flex', gap: 8, marginBottom: webResults.length > 0 ? 12 : 0 }}>
                <input value={webQuery} onChange={e => setWebQuery(e.target.value)} onKeyDown={e => e.key === 'Enter' && searchWeb()} style={{ flex: 1, padding: '9px 14px', border: `1px solid ${C.border}`, borderRadius: 6, fontSize: 13 }} />
                <Btn onClick={searchWeb} disabled={webLoading || !webQuery.trim()} variant="primary" style={{ fontSize: 11, whiteSpace: 'nowrap' }}>{webLoading ? 'Searching…' : 'Search'}</Btn>
              </div>
              {webResults.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {webResults.map((r, i) => (
                    <a key={i} href={r.url} target="_blank" rel="noreferrer" style={{ padding: '10px 14px', background: C.offWhite, border: `1px solid ${C.border}`, borderRadius: 6, textDecoration: 'none', color: C.text, display: 'block' }}>
                      <div style={{ fontSize: 12, fontWeight: 600, color: C.navy, marginBottom: 3 }}>{r.title}</div>
                      <div style={{ fontSize: 11, color: C.textMid, lineHeight: 1.5 }}>{(r.description || '').slice(0, 140)}…</div>
                      <div style={{ fontSize: 9, color: C.textLight, marginTop: 4, fontFamily: "'JetBrains Mono',monospace" }}>{(r.url || '').slice(0, 70)}</div>
                    </a>
                  ))}
                </div>
              )}
            </Card>

            {/* Intelligence Profile */}
            {profile && (
              <Card style={{ padding: 16 }}>
                <SectionTitle>Intelligence Profile</SectionTitle>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {profile.split('\n').filter(l => l.trim()).map((line, i) => {
                    const isHeading = line.match(/^[A-Z\s]+:/) && line.length < 40;
                    const isBullet = line.startsWith('•') || line.startsWith('-') || line.startsWith('*');
                    const text = line.replace(/^[•\-\*]\s*/, '').trim();
                    if (isHeading) return <div key={i} style={{ fontWeight: 700, fontSize: 11, letterSpacing: 1.2, textTransform: 'uppercase', color: C.navy, marginTop: 12, marginBottom: 4 }}>{line}</div>;
                    if (isBullet) return <div key={i} style={{ display: 'flex', gap: 8, fontSize: 13, lineHeight: 1.6, color: C.text }}><span style={{ color: C.navy, fontWeight: 700, flexShrink: 0 }}>•</span><span>{text}</span></div>;
                    return <div key={i} style={{ fontSize: 13, lineHeight: 1.6, color: C.text }}>{line}</div>;
                  })}
                </div>
              </Card>
            )}

            {/* Smart Reply Options */}
            <Card style={{ padding: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                <SectionTitle>Smart Reply Options</SectionTitle>
                <Btn onClick={generateReplies} disabled={replyLoading} variant="primary" style={{ fontSize: 10, padding: '5px 12px' }}><span className={replyLoading ? 'spin' : ''}>✦</span>{replyLoading ? 'Generating…' : 'Generate Replies'}</Btn>
              </div>
              {replyOptions.length === 0 && !replyLoading && <div style={{ fontSize: 12, color: C.textLight, fontStyle: 'italic' }}>Generate Profile first, then click Generate Replies for contextual options based on web research.</div>}
              {replyOptions.map((opt, i) => (
                <div key={i} style={{ padding: '10px 14px', background: C.offWhite, border: `1px solid ${C.border}`, borderRadius: 6, fontSize: 13, lineHeight: 1.6, marginBottom: 6, display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                  <div><span style={{ fontSize: 9, fontWeight: 700, color: C.textLight, marginRight: 8 }}>#{i + 1}</span>{opt}</div>
                  <button onClick={() => navigator.clipboard.writeText(opt).then(() => alert('Copied!'))} style={{ padding: '3px 10px', border: `1px solid ${C.border}`, borderRadius: 4, fontSize: 10, background: C.white, color: C.textMid, flexShrink: 0 }}>Copy</button>
                </div>
              ))}
            </Card>
          </>
        ) : (
          <Card style={{ height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: C.textLight }}>
            <div style={{ fontFamily: "'DM Serif Display',serif", fontSize: 24, color: C.navy, marginBottom: 8 }}>Intelligence Centre</div>
            <div style={{ fontSize: 13 }}>Select a VVIP contact to generate their intelligence profile and download PDF</div>
          </Card>
        )}
      </div>
    </div>
  );
}

// ─── ANALYTICS VIEW ───────────────────────────────────────────────────────────
function AnalyticsView({ contacts, conversations }) {
  const [period, setPeriod] = useState('7d');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [brief, setBrief] = useState('');
  const [briefLoading, setBriefLoading] = useState(false);

  const loadAnalytics = useCallback(async (p) => {
    setLoading(true);
    const res = await fetch(`/api/analytics?period=${p}`);
    const d = await res.json().catch(() => ({}));
    setData(d); setLoading(false);
  }, []);

  useEffect(() => { loadAnalytics(period); }, [period]);

  const generateBrief = async () => {
    if (!data) return;
    setBriefLoading(true); setBrief('');
    const stats = { totalReceived: data.totalReceived, totalSent: data.totalSent, responseRate: data.responseRate, unacknowledged: data.unacknowledged, vvipCount: data.vvip, avgResponseTime: 'N/A', topContact: data.topContacts?.[0]?.contact?.name || 'N/A', period };
    const res = await fetch('/api/analytics/brief', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ stats }) });
    const d = await res.json().catch(() => ({}));
    setBrief(d.brief || ''); setBriefLoading(false);
  };

  const periodLabels = { '24h': 'Last 24 hours', '3d': 'Last 3 days', '7d': 'Last 7 days', 'all': 'All time (90 days)' };
  const maxHourly = data ? Math.max(...data.hourlyDistribution, 1) : 1;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Period selector */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <div>
          <h1 style={{ fontFamily: "'DM Serif Display',serif", fontSize: 22, color: C.navy }}>Analytics</h1>
          <p style={{ fontSize: 12, color: C.textMid, marginTop: 2 }}>{periodLabels[period]}</p>
        </div>
        <div style={{ display: 'flex', gap: 6, marginLeft: 'auto' }}>
          {Object.entries(periodLabels).map(([p, label]) => (
            <button key={p} onClick={() => setPeriod(p)} style={{ padding: '6px 14px', borderRadius: 6, border: `1px solid ${period === p ? C.navy : C.border}`, fontSize: 12, fontWeight: 500, background: period === p ? C.navy : C.white, color: period === p ? '#fff' : C.textMid }}>
              {p === '24h' ? '24H' : p === '3d' ? '3D' : p === '7d' ? '7D' : 'All'}
            </button>
          ))}
        </div>
        <Btn onClick={() => loadAnalytics(period)} variant="secondary" style={{ fontSize: 11 }}>↻</Btn>
      </div>

      {loading ? (
        <Card style={{ padding: 60, textAlign: 'center' }}><div className="spin" style={{ fontSize: 24, display: 'inline-block', color: C.navy }}>↻</div></Card>
      ) : data ? (
        <>
          {/* KPI Grid */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 12 }}>
            {[
              { label: 'Messages Received', value: data.totalReceived, icon: '📩', color: C.blue },
              { label: 'Replies Sent', value: data.totalSent, icon: '✈️', color: C.green },
              { label: 'Response Rate', value: `${data.responseRate}%`, icon: '📊', color: data.responseRate >= 70 ? C.green : data.responseRate >= 40 ? C.amber : C.red },
              { label: 'Unacknowledged', value: data.unacknowledged, icon: '⚠️', color: data.unacknowledged > 0 ? C.red : C.green },
              { label: 'Active Convs.', value: data.activeConversations, icon: '💬', color: C.navy },
            ].map(({ label, value, icon, color }) => (
              <Card key={label} style={{ padding: 18, textAlign: 'center' }}>
                <div style={{ fontSize: 24, marginBottom: 8 }}>{icon}</div>
                <div style={{ fontFamily: "'DM Serif Display',serif", fontSize: 28, fontWeight: 700, color }}>{value}</div>
                <div style={{ fontSize: 10, color: C.textLight, letterSpacing: 1, textTransform: 'uppercase', marginTop: 4 }}>{label}</div>
              </Card>
            ))}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
            {/* Unacknowledged contacts */}
            <Card style={{ padding: 18 }}>
              <SectionTitle>Unacknowledged — Needs Attention</SectionTitle>
              {data.unackContacts?.length === 0
                ? <div style={{ fontSize: 12, color: C.green, fontStyle: 'italic' }}>✓ All conversations acknowledged</div>
                : data.unackContacts?.map((c, i) => (
                  <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 0', borderBottom: i < data.unackContacts.length - 1 ? `1px solid ${C.border}` : 'none' }}>
                    <Avatar name={c.name} size={32} tag={c.tag} />
                    <div style={{ flex: 1 }}>
                      <div style={{ fontSize: 13, fontWeight: 600, color: C.text }}>{c.name}</div>
                      <div style={{ fontSize: 11, color: C.textLight }}>{c.company || c.number}</div>
                    </div>
                    <TagChip tag={c.tag} />
                  </div>
                ))}
            </Card>

            {/* Contact breakdown */}
            <Card style={{ padding: 18 }}>
              <SectionTitle>Contact Breakdown</SectionTitle>
              {[
                { label: 'Official', value: data.official, color: C.blue, pct: Math.round(data.official / (data.totalContacts || 1) * 100) },
                { label: 'Personal', value: data.personal, color: '#e11d48', pct: Math.round(data.personal / (data.totalContacts || 1) * 100) },
                { label: 'Uncategorized', value: data.uncat, color: '#7c3aed', pct: Math.round(data.uncat / (data.totalContacts || 1) * 100) },
                { label: 'VVIP', value: data.vvip, color: C.gold, pct: Math.round(data.vvip / (data.totalContacts || 1) * 100) },
                { label: 'Important', value: data.important, color: '#f97316', pct: Math.round(data.important / (data.totalContacts || 1) * 100) },
              ].map(({ label, value, color, pct }) => (
                <div key={label} style={{ marginBottom: 10 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                    <span style={{ fontSize: 12, color: C.textMid }}>{label}</span>
                    <span style={{ fontSize: 12, fontWeight: 600, color: C.text }}>{value}</span>
                  </div>
                  <div style={{ height: 6, borderRadius: 3, background: C.border }}>
                    <div style={{ height: '100%', borderRadius: 3, background: color, width: `${pct}%`, transition: 'width .5s ease' }} />
                  </div>
                </div>
              ))}
            </Card>
          </div>

          {/* Hourly heatmap */}
          <Card style={{ padding: 18 }}>
            <SectionTitle>Message Activity — Hourly Distribution</SectionTitle>
            <div style={{ display: 'flex', gap: 3, alignItems: 'flex-end', height: 80 }}>
              {data.hourlyDistribution?.map((count, h) => (
                <div key={h} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
                  <div style={{ width: '100%', background: count > 0 ? C.navy : C.border, borderRadius: 2, height: `${Math.max((count / maxHourly) * 64, count > 0 ? 4 : 2)}px`, transition: 'height .3s ease', opacity: count > 0 ? 0.7 + (count / maxHourly) * 0.3 : 0.3 }} title={`${h}:00 — ${count} messages`} />
                  {h % 4 === 0 && <div style={{ fontSize: 8, color: C.textLight }}>{h}h</div>}
                </div>
              ))}
            </div>
          </Card>

          {/* Top contacts */}
          <Card style={{ padding: 18 }}>
            <SectionTitle>Most Active Contacts</SectionTitle>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {data.topContacts?.slice(0, 6).map((tc, i) => (
                <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '8px 0', borderBottom: i < 5 ? `1px solid ${C.border}` : 'none' }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: C.textLight, width: 20, textAlign: 'center' }}>#{i + 1}</div>
                  <Avatar name={tc.contact?.name} size={32} tag={tc.contact?.tag} />
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 13, fontWeight: 600 }}>{tc.contact?.name || 'Unknown'}</div>
                    <div style={{ fontSize: 11, color: C.textLight }}>{tc.contact?.company || tc.contact?.number}</div>
                  </div>
                  <div style={{ display: 'flex', gap: 12 }}>
                    <div style={{ textAlign: 'center' }}><div style={{ fontSize: 14, fontWeight: 700, color: C.blue }}>{tc.in}</div><div style={{ fontSize: 9, color: C.textLight }}>received</div></div>
                    <div style={{ textAlign: 'center' }}><div style={{ fontSize: 14, fontWeight: 700, color: C.green }}>{tc.out}</div><div style={{ fontSize: 9, color: C.textLight }}>sent</div></div>
                  </div>
                  <TagChip tag={tc.contact?.tag} />
                </div>
              ))}
            </div>
          </Card>

          {/* AI Executive Brief */}
          <Card style={{ padding: 18, background: C.navy }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
              <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: 1.5, textTransform: 'uppercase', color: C.gold }}>Executive AI Brief</div>
              <Btn onClick={generateBrief} disabled={briefLoading} style={{ fontSize: 10, padding: '5px 12px', background: 'rgba(255,255,255,0.1)', color: '#fff', border: '1px solid rgba(255,255,255,0.2)' }}><span className={briefLoading ? 'spin' : ''}>✦</span>{briefLoading ? 'Generating…' : 'Generate Brief'}</Btn>
            </div>
            {brief
              ? <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>{brief.split('\n').filter(l => l.trim()).map((line, i) => <div key={i} style={{ display: 'flex', gap: 8, fontSize: 13, lineHeight: 1.6, color: 'rgba(255,255,255,0.85)' }}><span style={{ color: C.gold, fontWeight: 700, flexShrink: 0 }}>•</span><span>{line.replace(/^[•\-]\s*/, '')}</span></div>)}</div>
              : <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.35)', fontStyle: 'italic' }}>Click Generate Brief for an AI executive summary of your communication patterns.</div>
            }
          </Card>
        </>
      ) : null}
    </div>
  );
}

// ─── LIVE VIEW ────────────────────────────────────────────────────────────────
function LiveView({ pending, boardStats, onReload }) {
  const [now, setNow] = useState(new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 30000); return () => clearInterval(t); }, []);
  useEffect(() => { const t = setInterval(onReload, 30000); return () => clearInterval(t); }, [onReload]);
  const time = now.toLocaleTimeString('en-AE', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Dubai' });
  const date = now.toLocaleDateString('en-AE', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Dubai' });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <Card style={{ background: C.navy, padding: '20px 28px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div>
          <div style={{ fontFamily: "'DM Serif Display',serif", fontSize: 48, color: C.white, lineHeight: 1 }}>{time}</div>
          <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.4)', marginTop: 6 }}>{date} · Dubai</div>
        </div>
        <div style={{ display: 'flex', gap: 32 }}>
          {[{ l: 'Pending', v: boardStats.total, c: boardStats.total > 0 ? '#f87171' : C.green }, { l: 'VVIP', v: boardStats.vvip, c: C.gold }, { l: 'Important', v: boardStats.important, c: '#fb923c' }, { l: 'Drafts', v: boardStats.drafted, c: '#a78bfa' }].map(({ l, v, c }) => (
            <div key={l} style={{ textAlign: 'center' }}>
              <div style={{ fontFamily: "'DM Serif Display',serif", fontSize: 40, fontWeight: 700, color: c }}>{v}</div>
              <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.35)', letterSpacing: 1.2, textTransform: 'uppercase' }}>{l}</div>
            </div>
          ))}
        </div>
      </Card>

      {pending.length === 0
        ? <Card style={{ padding: '50px 24px', textAlign: 'center' }}><div style={{ fontSize: 48, marginBottom: 10 }}>✓</div><div style={{ fontFamily: "'DM Serif Display',serif", fontSize: 22, color: C.navy }}>Inbox Zero</div><div style={{ fontSize: 13, color: C.textLight, marginTop: 6 }}>All conversations acknowledged</div></Card>
        : <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(360px,1fr))', gap: 12 }}>
          {pending.slice(0, 8).map(reply => {
            const c = reply.conversations?.contacts;
            if (!c) return null;
            return (
              <Card key={reply.id} style={{ padding: 18, borderLeft: `3px solid ${c.tag === 'VVIP' ? C.gold : c.tag === 'Important' ? '#f97316' : C.blue}` }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
                  <Avatar name={c.name} size={38} tag={c.tag} />
                  <div style={{ flex: 1 }}><div style={{ display: 'flex', alignItems: 'center', gap: 4 }}><span style={{ fontWeight: 600, fontSize: 14 }}>{c.name}</span><TagChip tag={c.tag} /></div><div style={{ fontSize: 11, color: C.textLight, marginTop: 1 }}>{fmtTime(reply.created_at)}</div></div>
                  {reply.status === 'drafted' && <Chip color="#92400e" bg="#fffbeb" border="#fde68a">DRAFT</Chip>}
                </div>
                <div style={{ padding: '8px 12px', background: C.offWhite, borderLeft: `3px solid ${C.navy}`, fontSize: 13, fontStyle: 'italic', color: C.navyMid, borderRadius: 4, lineHeight: 1.5 }}>"{reply.conversations?.last_message_preview || '…'}"</div>
                {reply.suggested_reply && <div style={{ marginTop: 8, fontSize: 12, color: C.textMid, background: C.offWhite, padding: '8px 12px', borderRadius: 4, lineHeight: 1.5 }}><span style={{ fontSize: 9, fontWeight: 700, color: C.textLight, display: 'block', marginBottom: 2 }}>SUGGESTED →</span>{reply.suggested_reply}</div>}
              </Card>
            );
          })}
        </div>
      }
      {pending.length > 8 && <div style={{ textAlign: 'center', fontSize: 12, color: C.textLight }}>+{pending.length - 8} more — switch to Board view</div>}
    </div>
  );
}

// ─── Message Popup ────────────────────────────────────────────────────────────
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
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(10,22,40,0.65)', backdropFilter: 'blur(6px)', display: 'flex', alignItems: 'flex-start', justifyContent: 'flex-end', padding: 24, zIndex: 200, animation: 'fadeIn .2s' }} onClick={onDismiss}>
      <div style={{ width: 480, background: C.white, borderRadius: 12, boxShadow: '0 24px 64px rgba(0,0,0,0.25)', overflow: 'hidden', animation: 'slideUp .25s ease-out' }} onClick={e => e.stopPropagation()}>
        <div style={{ background: C.navy, padding: '14px 18px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ width: 8, height: 8, borderRadius: '50%', background: C.gold, animation: 'pulse 1.4s infinite', display: 'inline-block' }} />
            <span style={{ fontFamily: "'DM Serif Display',serif", fontSize: 15, color: C.white }}>New Message</span>
            <TagChip tag={contact.tag} />
            {!contact.category && <Chip color="#a78bfa" bg="rgba(167,139,250,0.15)" border="rgba(167,139,250,0.3)">uncategorized</Chip>}
            {queue.length > 1 && <span style={{ fontSize: 10, color: 'rgba(255,255,255,0.4)' }}>+{queue.length - 1} more</span>}
          </div>
          <button onClick={onDismiss} style={{ background: 'none', border: 'none', color: 'rgba(255,255,255,0.5)', fontSize: 18, cursor: 'pointer' }}>✕</button>
        </div>

        <div style={{ padding: '14px 18px', background: C.offWhite, display: 'flex', alignItems: 'center', gap: 12 }}>
          <Avatar name={contact.name} size={40} tag={contact.tag} />
          <div><div style={{ fontWeight: 600, fontSize: 14, color: C.text }}>{contact.name}</div><div style={{ fontSize: 11, color: C.textLight }}>{contact.number}</div></div>
        </div>

        <div style={{ padding: '14px 18px 0', fontSize: 13, lineHeight: 1.7, fontStyle: 'italic', color: C.navyMid, borderLeft: `3px solid ${C.navy}`, margin: '14px 18px', background: C.offWhite, borderRadius: 4, padding: 14 }}>
          "{message.body}"
        </div>

        <div style={{ padding: '14px 18px', background: C.navy }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <span style={{ fontSize: 9, fontWeight: 700, letterSpacing: 1.5, textTransform: 'uppercase', color: C.gold }}>AI Reply Options</span>
            <span style={{ fontSize: 9, color: 'rgba(255,255,255,0.35)', fontFamily: "'JetBrains Mono',monospace" }}>OpenRouter</span>
          </div>
          {options.length > 1 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5, marginBottom: 10 }}>
              {options.map((opt, i) => (
                <button key={i} onClick={() => { setSelOpt(i); setText(opt); }} style={{ textAlign: 'left', padding: '8px 12px', border: `1px solid ${selOpt === i ? C.gold : 'rgba(255,255,255,0.1)'}`, borderRadius: 6, fontSize: 12, background: selOpt === i ? 'rgba(212,175,55,0.1)' : 'transparent', color: selOpt === i ? C.gold : 'rgba(255,255,255,0.55)', cursor: 'pointer', lineHeight: 1.5 }}>
                  <span style={{ fontSize: 9, fontWeight: 700, marginRight: 8, opacity: 0.5 }}>#{i + 1}</span>{opt}
                </button>
              ))}
            </div>
          )}
          <textarea value={text} onChange={e => setText(e.target.value)} rows={3} style={{ width: '100%', padding: '10px 14px', background: 'rgba(255,255,255,0.06)', color: C.white, border: '1px solid rgba(255,255,255,0.15)', borderRadius: 6, fontSize: 13, lineHeight: 1.6, resize: 'vertical', marginBottom: 10 }} />
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button onClick={regenerate} disabled={regen} style={{ padding: '8px 14px', border: '1px solid rgba(255,255,255,0.2)', borderRadius: 6, fontSize: 11, background: 'transparent', color: 'rgba(255,255,255,0.6)', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 5 }}><span className={regen ? 'spin' : ''}>↻</span>{regen ? 'Generating…' : 'Regenerate'}</button>
            <button onClick={saveDraft} style={{ padding: '8px 14px', border: '1px solid rgba(255,255,255,0.2)', borderRadius: 6, fontSize: 11, background: 'transparent', color: 'rgba(255,255,255,0.6)', cursor: 'pointer' }}>💾 Draft</button>
            <button onClick={onDismiss} style={{ padding: '8px 14px', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 6, fontSize: 11, background: 'transparent', color: 'rgba(255,255,255,0.35)', cursor: 'pointer' }}>Dismiss</button>
            <button onClick={send} disabled={sending || !text.trim()} style={{ padding: '8px 18px', border: 'none', borderRadius: 6, fontSize: 11, fontWeight: 600, background: sending ? 'rgba(255,255,255,0.2)' : C.gold, color: C.navy, cursor: sending ? 'not-allowed' : 'pointer' }}>{sending ? 'Sending…' : '✈ Approve & Send'}</button>
          </div>
          <div style={{ marginTop: 8, fontSize: 9, color: 'rgba(255,255,255,0.2)', textAlign: 'center' }}>Dismiss closes popup — message stays on Board until replied</div>
        </div>
      </div>
    </div>
  );
}
