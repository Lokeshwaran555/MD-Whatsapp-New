import React, { useState, useEffect, useCallback, useRef } from 'react';
import { io } from 'socket.io-client';
import { createClient } from '@supabase/supabase-js';

const SUPA_URL = import.meta.env.VITE_SUPABASE_URL;
const SUPA_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;
const supabase = (SUPA_URL && SUPA_KEY) ? createClient(SUPA_URL, SUPA_KEY) : null;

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

function Avatar({ name, size = 36 }) {
  const colors = ['#8b6f47','#5a7a8a','#a06060','#6a8060','#7a6080','#4a7a7a','#8a6a40'];
  const bg = colors[(name || '?').charCodeAt(0) % colors.length];
  return <div style={{ width: size, height: size, borderRadius: '50%', background: bg, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: "'Fraunces',serif", fontWeight: 600, fontSize: size * 0.42, flexShrink: 0 }}>{(name || '?').charAt(0).toUpperCase()}</div>;
}

function TagBadge({ tag }) {
  if (!tag) return null;
  const s = { VVIP: { bg: '#1a1814', color: '#d4af37', border: '1px solid #d4af37' }, Important: { bg: '#fff4e1', color: '#a05a00', border: '1px solid #e8c891' }, Normal: { bg: '#f0ede6', color: '#6a6358', border: '1px solid #d8d2c5' } }[tag] || {};
  return <span style={{ ...s, fontSize: 9, padding: '2px 7px', borderRadius: 3, fontWeight: 700, letterSpacing: 0.8, textTransform: 'uppercase', marginLeft: 6 }}>{tag}</span>;
}

function Pill({ children, color = '#6a6358', bg = '#f0ede6', style = {} }) {
  return <span style={{ fontSize: 9, padding: '2px 6px', borderRadius: 3, fontWeight: 600, background: bg, color, letterSpacing: 0.5, ...style }}>{children}</span>;
}

function Btn({ onClick, disabled, style = {}, children }) {
  return <button onClick={onClick} disabled={disabled} style={{ fontFamily: 'inherit', cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.6 : 1, ...style }}>{children}</button>;
}

const VIEWS = { BOARD: 'board', CONTACTS: 'contacts', VVIP: 'vvip', LIVE: 'live' };

const CSS = `
@import url('https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,400;9..144,600;9..144,700&family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400;500&display=swap');
*{box-sizing:border-box;margin:0;padding:0}
body{background:#f0ede6;font-family:'Inter',sans-serif;color:#1a1814}
button{font-family:inherit;cursor:pointer;transition:all .15s}
textarea,input{font-family:inherit}
textarea:focus,input:focus{outline:2px solid #1a1814;outline-offset:-2px}
::-webkit-scrollbar{width:5px}::-webkit-scrollbar-thumb{background:#d8d2c5;border-radius:4px}
@keyframes pulse{0%,100%{opacity:1;transform:scale(1)}50%{opacity:.4;transform:scale(1.5)}}
@keyframes spin{to{transform:rotate(360deg)}}
@keyframes slideUp{from{transform:translateY(20px);opacity:0}to{transform:translateY(0);opacity:1}}
@keyframes fadeIn{from{opacity:0}to{opacity:1}}
`;

// ─── App root ─────────────────────────────────────────────────────────────────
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
    <div style={{ minHeight: '100vh', background: 'linear-gradient(135deg,#faf8f3,#f0ede6)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ width: 440, background: '#fff', border: '1px solid #e8e2d4', borderRadius: 10, padding: 36, boxShadow: '0 12px 40px rgba(0,0,0,0.08)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 24 }}>
          <div style={{ width: 44, height: 44, borderRadius: 6, background: '#1a1814', color: '#d4af37', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: "'Fraunces',serif", fontWeight: 700, fontSize: 16 }}>MD</div>
          <div><div style={{ fontFamily: "'Fraunces',serif", fontSize: 20, fontWeight: 600 }}>MD Console</div><div style={{ fontSize: 10, letterSpacing: 1.5, textTransform: 'uppercase', opacity: 0.5 }}>WhatsApp Assistant</div></div>
        </div>
        <hr style={{ border: 'none', borderTop: '1px solid #e8e2d4', marginBottom: 24 }} />
        <h2 style={{ fontFamily: "'Fraunces',serif", fontSize: 22, marginBottom: 20 }}>Pair WhatsApp</h2>
        {status.qr
          ? <><div style={{ background: '#fff', padding: 12, border: '1px solid #e8e2d4', borderRadius: 6, display: 'flex', justifyContent: 'center', marginBottom: 16 }}><img src={status.qr} alt="QR" style={{ width: 280, height: 280 }} /></div><p style={{ fontSize: 11, color: '#6a6358', fontStyle: 'italic', background: '#faf8f3', padding: '10px 14px', borderRadius: 4 }}>Open WhatsApp → Settings → Linked Devices → Link a Device → scan</p></>
          : <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14, padding: '40px 0' }}><div style={{ width: 36, height: 36, borderRadius: '50%', border: '3px solid #e8e2d4', borderTopColor: '#d4af37', animation: 'spin .9s linear infinite' }} /><div style={{ fontSize: 12, color: '#6a6358' }}>{status.whatsapp === 'disconnected' ? 'Connecting…' : 'Generating QR…'}</div></div>
        }
        <div style={{ marginTop: 16, paddingTop: 14, borderTop: '1px solid #f0ede6', fontSize: 10, opacity: 0.5, letterSpacing: 1, textTransform: 'uppercase' }}>Status: {status.whatsapp}</div>
      </div>
    </div>
  );
}

// ─── Dashboard ────────────────────────────────────────────────────────────────
function Dashboard({ socket }) {
  const [view, setView] = useState(VIEWS.BOARD);
  const [contacts, setContacts] = useState([]);
  const [conversations, setConversations] = useState([]);
  const [pending, setPending] = useState([]);
  const [syncing, setSyncing] = useState(false);
  const [models, setModels] = useState([]);
  const [activeModel, setActiveModelState] = useState('');
  const [showModelPicker, setShowModelPicker] = useState(false);

  useEffect(() => {
    fetch('/api/models').then(r => r.json()).then(d => {
      setModels(d.models || []);
      setActiveModelState(d.active || '');
    }).catch(() => {});
  }, []);

  const selectModel = async (modelId) => {
    await fetch('/api/models/select', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ modelId }) });
    setActiveModelState(modelId);
    setShowModelPicker(false);
  };

  const activeModelInfo = models.find(m => m.id === activeModel);
  const [popupQueue, setPopupQueue] = useState([]);
  const [personalUnlocked, setPersonalUnlocked] = useState(false);
  const popup = popupQueue[0] || null;

  const loadPending = useCallback(async () => {
    const r = await fetch('/api/pending');
    const d = await r.json().catch(() => []);
    setPending(Array.isArray(d) ? d : []);
  }, []);

  useEffect(() => {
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
        new Notification(`📩 ${contact.name}`, { body: message.body, tag: contact.id });
      }
    };
    const onSync = ({ count }) => {
      setSyncing(false);
      if (supabase) Promise.all([
        supabase.from('contacts').select('*').order('updated_at', { ascending: false }),
        supabase.from('conversations').select('*').order('last_message_at', { ascending: false })
      ]).then(([{ data: c }, { data: cv }]) => { setContacts(c || []); setConversations(cv || []); });
    };
    const onReplySent = () => loadPending();
    socket.on('new_message', onMsg);
    socket.on('sync_complete', onSync);
    socket.on('reply_sent', onReplySent);
    // MD replied from phone — auto-acknowledge
    socket.on('conversation_acknowledged', ({ contactId, conversationId }) => {
      setConversations(p => p.map(c => c.id === conversationId ? { ...c, status: 'done', unread_count: 0 } : c));
      loadPending();
    });
    socket.on('contact_created', c => setContacts(p => p.find(x => x.id === c.id) ? p : [c, ...p]));
    socket.on('contact_updated', c => setContacts(p => mergeRow(p, { eventType: 'UPDATE', new: c })));
    socket.on('conversation_updated', cv => setConversations(p => mergeRow(p, { eventType: 'UPDATE', new: cv })));
    return () => { socket.off('new_message', onMsg); socket.off('sync_complete', onSync); socket.off('reply_sent', onReplySent); socket.off('contact_created'); socket.off('contact_updated'); socket.off('conversation_updated'); };
  }, [socket, loadPending]);

  useEffect(() => { if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission(); }, []);

  const setCategory = useCallback(async (id, category) => {
    setContacts(p => p.map(c => c.id === id ? { ...c, category } : c));
    await fetch(`/api/contacts/${id}/category`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ category }) });
  }, []);

  const updateContact = useCallback(async (id, fields) => {
    setContacts(p => p.map(c => c.id === id ? { ...c, ...fields } : c));
    await fetch(`/api/contacts/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(fields) });
  }, []);

  // Category-wise counts for board header
  const boardStats = {
    vvip: pending.filter(r => r.conversations?.contacts?.tag === 'VVIP').length,
    important: pending.filter(r => r.conversations?.contacts?.tag === 'Important').length,
    normal: pending.filter(r => r.conversations?.contacts?.tag === 'Normal').length,
    uncat: pending.filter(r => r.conversations?.contacts?.category == null).length,
    drafted: pending.filter(r => r.status === 'drafted').length,
    total: pending.length,
  };

  const allStats = {
    pending: pending.length,
    uncat: contacts.filter(c => c.category == null).length,
    official: contacts.filter(c => c.category === 'official').length,
    vvip: contacts.filter(c => c.tag === 'VVIP' && c.category !== 'personal').length,
    personal: contacts.filter(c => c.category === 'personal').length,
  };

  return (
    <div style={{ minHeight: '100vh', background: '#f0ede6', display: 'flex', flexDirection: 'column' }}>
      {/* ── Header ── */}
      <header style={{ background: '#fff', borderBottom: '1px solid #e8e2d4', padding: '10px 20px', display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', position: 'sticky', top: 0, zIndex: 50, boxShadow: '0 1px 4px rgba(0,0,0,0.04)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ width: 36, height: 36, borderRadius: 5, background: '#1a1814', color: '#d4af37', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: "'Fraunces',serif", fontWeight: 700, fontSize: 13 }}>MD</div>
          <div><div style={{ fontFamily: "'Fraunces',serif", fontSize: 15, fontWeight: 600, lineHeight: 1 }}>MD Console</div><div style={{ fontSize: 9, letterSpacing: 1.5, textTransform: 'uppercase', opacity: 0.45 }}>WhatsApp Assistant</div></div>
        </div>

        <nav style={{ display: 'flex', gap: 3, marginLeft: 8 }}>
          {[{ id: VIEWS.BOARD, label: '📋 Board', badge: boardStats.total }, { id: VIEWS.CONTACTS, label: '👥 Contacts' }, { id: VIEWS.VVIP, label: '⭐ VVIP' }, { id: VIEWS.LIVE, label: '📺 Live' }].map(tab => (
            <button key={tab.id} onClick={() => setView(tab.id)}
              style={{ position: 'relative', padding: '6px 13px', borderRadius: 5, border: '1px solid', fontSize: 12, fontWeight: 500, background: view === tab.id ? '#1a1814' : 'transparent', color: view === tab.id ? '#d4af37' : '#6a6358', borderColor: view === tab.id ? '#1a1814' : 'transparent' }}>
              {tab.label}
              {tab.badge > 0 && <span style={{ position: 'absolute', top: -5, right: -5, background: '#c64545', color: '#fff', borderRadius: '50%', width: 17, height: 17, fontSize: 9, display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, border: '2px solid #fff' }}>{tab.badge}</span>}
            </button>
          ))}
        </nav>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '5px 12px', background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 20, fontSize: 11, color: '#166534', fontWeight: 500 }}>
          <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#22c55e', animation: 'pulse 2s infinite', display: 'inline-block' }} />
          Connected · MD line
        </div>

        <button onClick={async () => { setSyncing(true); await fetch('/api/sync', { method: 'POST' }); }} disabled={syncing}
          style={{ padding: '5px 12px', border: '1px solid #e8e2d4', borderRadius: 5, fontSize: 11, background: '#fff', color: '#6a6358', display: 'flex', alignItems: 'center', gap: 5 }}>
          <span style={{ display: 'inline-block', animation: syncing ? 'spin 1s linear infinite' : 'none' }}>↻</span>
          {syncing ? 'Syncing…' : 'Sync'}
        </button>

        {/* Model selector */}
        <div style={{ position: 'relative' }}>
          <button onClick={() => setShowModelPicker(!showModelPicker)}
            style={{ padding: '5px 12px', border: '1px solid #e8e2d4', borderRadius: 5, fontSize: 11, background: activeModelInfo?.tier === 'paid' ? '#fff4e1' : '#f0fdf4', color: activeModelInfo?.tier === 'paid' ? '#a05a00' : '#166534', display: 'flex', alignItems: 'center', gap: 5, fontWeight: 500 }}>
            🤖 {activeModelInfo?.label || 'Select Model'}
            <span style={{ fontSize: 9, opacity: 0.6 }}>{activeModelInfo?.tier === 'free' ? '(free)' : '(paid)'}</span>
            ▾
          </button>
          {showModelPicker && (
            <div style={{ position: 'absolute', top: '110%', left: 0, background: '#fff', border: '1px solid #e8e2d4', borderRadius: 8, boxShadow: '0 8px 24px rgba(0,0,0,0.12)', zIndex: 200, minWidth: 280, overflow: 'hidden' }}>
              <div style={{ padding: '8px 12px', borderBottom: '1px solid #f0ede6', fontSize: 9, letterSpacing: 1.2, textTransform: 'uppercase', fontWeight: 700, opacity: 0.55 }}>FREE MODELS</div>
              {models.filter(m => m.tier === 'free').map(m => (
                <button key={m.id} onClick={() => selectModel(m.id)}
                  style={{ width: '100%', textAlign: 'left', padding: '9px 14px', border: 'none', background: activeModel === m.id ? '#f0fdf4' : '#fff', borderLeft: activeModel === m.id ? '3px solid #22c55e' : '3px solid transparent', cursor: 'pointer' }}>
                  <div style={{ fontSize: 12, fontWeight: 600, color: '#1a1814' }}>{m.label} {activeModel === m.id && '✓'}</div>
                  <div style={{ fontSize: 10, color: '#6a6358', marginTop: 1 }}>{m.note}</div>
                </button>
              ))}
              <div style={{ padding: '8px 12px', borderBottom: '1px solid #f0ede6', borderTop: '1px solid #f0ede6', fontSize: 9, letterSpacing: 1.2, textTransform: 'uppercase', fontWeight: 700, opacity: 0.55 }}>PAID MODELS (uses OpenRouter credits)</div>
              {models.filter(m => m.tier === 'paid').map(m => (
                <button key={m.id} onClick={() => selectModel(m.id)}
                  style={{ width: '100%', textAlign: 'left', padding: '9px 14px', border: 'none', background: activeModel === m.id ? '#fff4e1' : '#fff', borderLeft: activeModel === m.id ? '3px solid #d4af37' : '3px solid transparent', cursor: 'pointer' }}>
                  <div style={{ fontSize: 12, fontWeight: 600, color: '#1a1814' }}>{m.label} {activeModel === m.id && '✓'}</div>
                  <div style={{ fontSize: 10, color: '#6a6358', marginTop: 1 }}>{m.note}</div>
                </button>
              ))}
            </div>
          )}
        </div>

        <div style={{ marginLeft: 'auto', display: 'flex', gap: 18 }}>
          {[{ label: 'Pending', val: allStats.pending, color: allStats.pending > 0 ? '#c64545' : '#1a1814' }, { label: 'Uncat.', val: allStats.uncat, color: '#8a7cc7' }, { label: 'Official', val: allStats.official, color: '#3a7a4a' }, { label: 'VVIP', val: allStats.vvip, color: '#d4af37' }, { label: 'Personal', val: allStats.personal, color: '#999' }].map(({ label, val, color }) => (
            <div key={label} style={{ textAlign: 'right' }}>
              <div style={{ fontSize: 18, fontWeight: 700, color, fontFamily: "'Fraunces',serif" }}>{val}</div>
              <div style={{ fontSize: 8, letterSpacing: 1.2, textTransform: 'uppercase', opacity: 0.5 }}>{label}</div>
            </div>
          ))}
        </div>
      </header>

      <div style={{ flex: 1, padding: '16px 20px', overflow: 'hidden' }}>
        {view === VIEWS.BOARD && <BoardView pending={pending} boardStats={boardStats} onReload={loadPending} />}
        {view === VIEWS.CONTACTS && <ContactsView contacts={contacts} conversations={conversations} onSetCategory={setCategory} onUpdateContact={updateContact} personalUnlocked={personalUnlocked} onUnlockPersonal={setPersonalUnlocked} />}
        {view === VIEWS.VVIP && <VVIPView contacts={contacts} onUpdateContact={updateContact} />}
        {view === VIEWS.LIVE && <LiveView pending={pending} boardStats={boardStats} contacts={contacts} conversations={conversations} onReload={loadPending} />}
      </div>

      {/* Popup — dismiss only closes popup, message stays on board */}
      {popup && (
        <MsgPopup
          popup={popup}
          queue={popupQueue}
          onDismiss={() => setPopupQueue(q => q.slice(1))}
          onSent={() => { setPopupQueue(q => q.slice(1)); loadPending(); }}
        />
      )}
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
    if (filter === 'uncat') return c?.category == null;
    if (filter === 'drafted') return r.status === 'drafted';
    return true;
  });

  return (
    <div>
      {/* Board header with category counts */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14, flexWrap: 'wrap' }}>
        <h2 style={{ fontFamily: "'Fraunces',serif", fontSize: 20, fontWeight: 600 }}>Unacknowledged</h2>

        {/* Category count pills — clickable filters */}
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {[
            { id: 'all', label: `All`, count: boardStats.total, color: '#1a1814', bg: '#f0ede6' },
            { id: 'vvip', label: '⭐ VVIP', count: boardStats.vvip, color: '#d4af37', bg: '#1a1814' },
            { id: 'important', label: '🔶 Important', count: boardStats.important, color: '#a05a00', bg: '#fff4e1' },
            { id: 'normal', label: '🟢 Normal', count: boardStats.normal, color: '#3a6a3a', bg: '#e8f5e8' },
            { id: 'uncat', label: '⚪ Uncat.', count: boardStats.uncat, color: '#5a4a8a', bg: '#ede8f5' },
            { id: 'drafted', label: '💾 Drafts', count: boardStats.drafted, color: '#a05a00', bg: '#fff4e1' },
          ].map(({ id, label, count, color, bg }) => (
            <button key={id} onClick={() => setFilter(id)}
              style={{ padding: '4px 10px', borderRadius: 20, border: `1px solid ${filter === id ? color : '#e8e2d4'}`, fontSize: 11, fontWeight: 600, background: filter === id ? bg : '#fff', color: filter === id ? color : '#6a6358', display: 'flex', alignItems: 'center', gap: 5 }}>
              {label}
              <span style={{ background: filter === id ? 'rgba(0,0,0,0.15)' : '#f0ede6', color: filter === id ? color : '#6a6358', borderRadius: 10, padding: '1px 6px', fontSize: 10, fontWeight: 700 }}>{count}</span>
            </button>
          ))}
        </div>

        <button onClick={onReload} style={{ marginLeft: 'auto', padding: '5px 12px', border: '1px solid #e8e2d4', borderRadius: 5, fontSize: 11, background: '#fff', color: '#6a6358' }}>↻ Refresh</button>
      </div>

      {filtered.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '60px 20px', background: '#fff', borderRadius: 8, border: '1px solid #e8e2d4' }}>
          <div style={{ fontSize: 48, marginBottom: 12 }}>✓</div>
          <div style={{ fontFamily: "'Fraunces',serif", fontSize: 18, color: '#3a7a4a' }}>All clear — inbox zero</div>
          <div style={{ fontSize: 12, color: '#999', marginTop: 6 }}>No pending replies in this category</div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {filtered.map(reply => <BoardCard key={reply.id} reply={reply} onReload={onReload} />)}
        </div>
      )}
    </div>
  );
}

function BoardCard({ reply, onReload }) {
  const contact = reply.conversations?.contacts;
  if (!contact) return null;
  const [text, setText] = useState(reply.draft_reply || reply.suggested_reply || '');
  const [options, setOptions] = useState(reply.options || []);
  const [selectedOpt, setSelectedOpt] = useState(0);
  const [regenerating, setRegenerating] = useState(false);
  const [sending, setSending] = useState(false);
  const isDraft = reply.status === 'drafted';

  const borderColor = { VVIP: '#d4af37', Important: '#e8a020', Normal: '#3a9a4a' }[contact.tag] || '#8a7cc7';

  const regenerate = async () => {
    setRegenerating(true);
    const res = await fetch(`/api/replies/${reply.id}/regenerate`, { method: 'POST' });
    const data = await res.json().catch(() => ({}));
    if (data.options?.length) { setOptions(data.options); setText(data.options[0]); setSelectedOpt(0); }
    setRegenerating(false);
  };

  const send = async () => {
    setSending(true);
    const res = await fetch(`/api/replies/${reply.id}/send`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ approvedText: text }) });
    if (!res.ok) { alert('Send failed — check connection'); setSending(false); return; }
    onReload();
  };

  const saveDraft = async () => {
    await fetch(`/api/replies/${reply.id}/draft`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ draftText: text }) });
    onReload();
  };

  const dismissFromBoard = async () => {
    if (!window.confirm('Remove this from board without replying?')) return;
    await fetch(`/api/replies/${reply.id}/dismiss-board`, { method: 'POST' });
    onReload();
  };

  return (
    <div style={{ background: '#fff', borderRadius: 8, border: '1px solid #e8e2d4', borderLeft: `4px solid ${borderColor}`, padding: 18, animation: 'slideUp .2s ease-out' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
        <Avatar name={contact.name} size={40} />
        <div style={{ flex: 1 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <span style={{ fontWeight: 600, fontSize: 15 }}>{contact.name}</span>
            <TagBadge tag={contact.tag} />
            {isDraft && <Pill color="#a05a00" bg="#fff4e1">DRAFT SAVED</Pill>}
            {contact.category == null && <Pill color="#5a4a8a" bg="#ede8f5">UNCATEGORIZED</Pill>}
          </div>
          <div style={{ fontSize: 11, color: '#999', marginTop: 2, fontFamily: 'JetBrains Mono,monospace' }}>
            {[contact.designation, contact.company, contact.region].filter(Boolean).join(' · ') || contact.number} · {fmtTime(reply.created_at)}
          </div>
        </div>
      </div>

      {/* Incoming message */}
      <div style={{ padding: '10px 14px', background: '#faf8f3', borderLeft: '3px solid #d4af37', borderRadius: 2, fontSize: 13, fontStyle: 'italic', color: '#3a3530', marginBottom: 14, lineHeight: 1.6 }}>
        "{reply.conversations?.last_message_preview || '…'}"
      </div>

      {/* 3 AI options */}
      {options.length > 0 && (
        <div style={{ marginBottom: 12 }}>
          <div style={{ fontSize: 9, letterSpacing: 1.2, textTransform: 'uppercase', color: '#d4af37', fontWeight: 700, marginBottom: 6 }}>AI REPLY OPTIONS — CLICK TO SELECT</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
            {options.map((opt, i) => (
              <button key={i} onClick={() => { setSelectedOpt(i); setText(opt); }}
                style={{ textAlign: 'left', padding: '9px 12px', border: `1.5px solid ${selectedOpt === i ? '#1a1814' : '#e8e2d4'}`, borderRadius: 6, fontSize: 13, background: selectedOpt === i ? '#f5f1e8' : '#fdfcf9', color: selectedOpt === i ? '#1a1814' : '#6a6358', lineHeight: 1.5 }}>
                <span style={{ fontSize: 9, fontWeight: 700, marginRight: 8, color: selectedOpt === i ? '#d4af37' : '#bbb' }}>#{i + 1}</span>{opt}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Editable reply */}
      <div style={{ marginBottom: 12 }}>
        <div style={{ fontSize: 9, letterSpacing: 1.2, textTransform: 'uppercase', color: '#6a6358', fontWeight: 600, marginBottom: 5 }}>
          {options.length > 0 ? 'EDIT BEFORE SENDING' : 'SUGGESTED REPLY'}
        </div>
        <textarea value={text} onChange={e => setText(e.target.value)} rows={3}
          style={{ width: '100%', padding: '10px 12px', border: '1px solid #d8d2c5', borderRadius: 5, fontSize: 13, lineHeight: 1.6, resize: 'vertical', background: '#fdfcf9' }} />
      </div>

      {/* Actions */}
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
        <Btn onClick={dismissFromBoard} style={{ padding: '7px 12px', border: '1px solid #e8e2d4', borderRadius: 5, fontSize: 11, background: 'transparent', color: '#bbb' }}>✕ Remove</Btn>
        <Btn onClick={regenerate} disabled={regenerating} style={{ padding: '7px 12px', border: '1px solid #e8e2d4', borderRadius: 5, fontSize: 11, background: '#fff', color: '#6a6358', display: 'flex', alignItems: 'center', gap: 4 }}>
          <span style={{ display: 'inline-block', animation: regenerating ? 'spin 1s linear infinite' : 'none' }}>↻</span>
          {regenerating ? 'Generating…' : 'Regenerate'}
        </Btn>
        <Btn onClick={saveDraft} style={{ padding: '7px 12px', border: '1px solid #d8d2c5', borderRadius: 5, fontSize: 11, background: '#fff', color: '#6a6358' }}>💾 Draft</Btn>
        <Btn onClick={send} disabled={sending || !text.trim()} style={{ padding: '7px 18px', border: 'none', borderRadius: 5, fontSize: 11, fontWeight: 700, letterSpacing: 0.5, textTransform: 'uppercase', background: sending ? '#999' : '#1a1814', color: '#d4af37' }}>
          {sending ? 'Sending…' : '✈ Approve & Send'}
        </Btn>
      </div>
    </div>
  );
}

// ─── CONTACTS VIEW ────────────────────────────────────────────────────────────
function ContactsView({ contacts, conversations, onSetCategory, onUpdateContact, personalUnlocked, onUnlockPersonal }) {
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [pwInput, setPwInput] = useState('');
  const [pwError, setPwError] = useState('');

  useEffect(() => {
    if (!selectedId) return;
    setLoadingMsgs(true);
    fetch(`/api/contacts/${selectedId}/messages`)
      .then(r => r.json())
      .then(d => { setMessages(Array.isArray(d) ? d : []); setLoadingMsgs(false); })
      .catch(() => setLoadingMsgs(false));
  }, [selectedId]);

  useEffect(() => {
    if (!supabase || !selectedId) return;
    const ch = supabase.channel(`msgs-${selectedId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `contact_id=eq.${selectedId}` }, p => setMessages(prev => [p.new, ...prev]))
      .subscribe();
    return () => supabase.removeChannel(ch);
  }, [selectedId]);

  const handlePersonalTabClick = () => {
    if (personalUnlocked) { setFilter('personal'); return; }
    setShowPasswordModal(true);
  };

  const submitPassword = async () => {
    const res = await fetch('/api/auth/personal', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: pwInput }) });
    if (res.ok) { onUnlockPersonal(true); setFilter('personal'); setShowPasswordModal(false); setPwInput(''); setPwError(''); }
    else { setPwError('Wrong password. Try again.'); }
  };

  const stats = {
    all: conversations.length,
    official: contacts.filter(c => c.category === 'official').length,
    personal: contacts.filter(c => c.category === 'personal').length,
    uncat: contacts.filter(c => c.category == null).length,
    pending: conversations.filter(c => c.status === 'pending' && contacts.find(x => x.id === c.contact_id)?.category !== 'personal').length,
  };

  const allRows = conversations
    .map(c => ({ ...c, contact: contacts.find(x => x.id === c.contact_id) }))
    .filter(c => c.contact)
    .filter(c => {
      if (filter === 'official') return c.contact.category === 'official';
      if (filter === 'personal') return c.contact.category === 'personal';
      if (filter === 'uncategorized') return c.contact.category == null;
      if (filter === 'vvip') return c.contact.tag === 'VVIP';
      if (filter === 'important') return c.contact.tag === 'Important';
      if (filter === 'pending') return c.status === 'pending' && c.contact.category !== 'personal';
      if (filter === 'done') return c.status === 'done';
      return true;
    })
    .filter(c => !search || (c.contact.name || '').toLowerCase().includes(search.toLowerCase()) || (c.contact.number || '').includes(search) || (c.contact.company || '').toLowerCase().includes(search.toLowerCase()))
    .sort((a, b) => new Date(b.last_message_at || 0) - new Date(a.last_message_at || 0));

  const selected = contacts.find(c => c.id === selectedId);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: 'calc(100vh - 100px)', gap: 10 }}>
      {/* Password Modal */}
      {showPasswordModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 200 }} onClick={() => setShowPasswordModal(false)}>
          <div style={{ background: '#fff', borderRadius: 10, padding: 28, width: 340, boxShadow: '0 20px 60px rgba(0,0,0,0.2)', animation: 'slideUp .2s' }} onClick={e => e.stopPropagation()}>
            <div style={{ fontFamily: "'Fraunces',serif", fontSize: 18, fontWeight: 600, marginBottom: 6 }}>🔒 Personal Chats</div>
            <div style={{ fontSize: 12, color: '#6a6358', marginBottom: 18 }}>Enter password to view personal contacts</div>
            <input type="password" placeholder="Password" value={pwInput} onChange={e => setPwInput(e.target.value)} onKeyDown={e => e.key === 'Enter' && submitPassword()}
              style={{ width: '100%', padding: '10px 12px', border: '1px solid #d8d2c5', borderRadius: 5, fontSize: 14, marginBottom: 10 }} autoFocus />
            {pwError && <div style={{ fontSize: 12, color: '#c64545', marginBottom: 10 }}>{pwError}</div>}
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button onClick={() => { setShowPasswordModal(false); setPwInput(''); setPwError(''); }} style={{ padding: '8px 16px', border: '1px solid #e8e2d4', borderRadius: 5, fontSize: 12, background: '#fff', color: '#6a6358' }}>Cancel</button>
              <button onClick={submitPassword} style={{ padding: '8px 18px', border: 'none', borderRadius: 5, fontSize: 12, fontWeight: 600, background: '#1a1814', color: '#d4af37' }}>Unlock</button>
            </div>
          </div>
        </div>
      )}

      {/* Filter bar */}
      <div style={{ background: '#fff', border: '1px solid #e8e2d4', borderRadius: 6, padding: '10px 14px', display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: 3, flexWrap: 'wrap' }}>
          {[
            { id: 'all', label: `All (${stats.all})` },
            { id: 'uncategorized', label: `Uncat. (${stats.uncat})` },
            { id: 'official', label: `Official (${stats.official})` },
            { id: 'vvip', label: 'VVIP' },
            { id: 'important', label: 'Important' },
            { id: 'pending', label: `Pending (${stats.pending})` },
            { id: 'done', label: 'Done' },
          ].map(f => (
            <button key={f.id} onClick={() => setFilter(f.id)}
              style={{ padding: '5px 11px', borderRadius: 4, border: '1px solid', fontSize: 11, fontWeight: 500, background: filter === f.id ? '#1a1814' : 'transparent', color: filter === f.id ? '#d4af37' : '#6a6358', borderColor: filter === f.id ? '#1a1814' : 'transparent' }}>
              {f.label}
            </button>
          ))}
          {/* Personal — password protected */}
          <button onClick={handlePersonalTabClick}
            style={{ padding: '5px 11px', borderRadius: 4, border: '1px solid', fontSize: 11, fontWeight: 500, background: filter === 'personal' ? '#a06060' : 'transparent', color: filter === 'personal' ? '#fff' : '#a06060', borderColor: filter === 'personal' ? '#a06060' : '#d8c5c5', display: 'flex', alignItems: 'center', gap: 4 }}>
            {personalUnlocked ? '🔓' : '🔒'} Personal ({stats.personal})
          </button>
        </div>
        <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 6, background: '#faf8f3', border: '1px solid #e8e2d4', borderRadius: 4, padding: '5px 10px', minWidth: 200 }}>
          <span style={{ opacity: 0.4 }}>🔍</span>
          <input placeholder="Search name, number, company…" value={search} onChange={e => setSearch(e.target.value)}
            style={{ border: 'none', background: 'transparent', flex: 1, fontSize: 12 }} />
        </div>
      </div>

      <div style={{ flex: 1, display: 'grid', gridTemplateColumns: '360px 1fr', gap: 10, minHeight: 0 }}>
        {/* Left */}
        <div style={{ background: '#fff', border: '1px solid #e8e2d4', borderRadius: 6, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
          <div style={{ padding: '10px 14px', borderBottom: '1px solid #e8e2d4', fontSize: 9, letterSpacing: 1.5, textTransform: 'uppercase', opacity: 0.55, fontWeight: 600 }}>
            👥 Contacts · {allRows.length}
          </div>
          <div style={{ flex: 1, overflowY: 'auto' }}>
            {allRows.length === 0 && <div style={{ padding: 24, textAlign: 'center', color: '#999', fontSize: 12 }}>No contacts match this filter.</div>}
            {allRows.map(c => {
              const isActive = c.contact.id === selectedId;
              const isPersonal = c.contact.category === 'personal';
              return (
                <div key={c.contact.id} onClick={() => setSelectedId(c.contact.id)}
                  style={{ display: 'flex', alignItems: 'flex-start', gap: 10, padding: '11px 14px', borderBottom: '1px solid #f0ede6', cursor: 'pointer', background: isActive ? '#f5f1e8' : 'transparent', borderLeft: isActive ? '3px solid #d4af37' : '3px solid transparent', paddingLeft: isActive ? 11 : 14 }}>
                  <Avatar name={c.contact.name} size={36} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center' }}>
                      <span style={{ fontWeight: 600, fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.contact.name || c.contact.number}</span>
                      <TagBadge tag={c.contact.tag} />
                    </div>
                    <div style={{ fontSize: 10, color: '#999', marginTop: 2, fontFamily: 'JetBrains Mono,monospace', display: 'flex', gap: 4 }}>
                      <span>{c.contact.number}</span><span>·</span><span>{fmtTime(c.last_message_at)}</span>
                    </div>
                    {c.last_message_preview && <div style={{ fontSize: 11, color: '#6a6358', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.last_message_preview}</div>}
                    <div style={{ display: 'flex', gap: 4, marginTop: 3, flexWrap: 'wrap' }}>
                      {c.contact.category == null && <Pill color="#5a4a8a" bg="#ede8f5">needs categorizing</Pill>}
                      {c.contact.category === 'official' && <Pill color="#3a6a3a" bg="#e8f5e8">official</Pill>}
                      {isPersonal && <Pill color="#a06060" bg="#fde8e8">personal</Pill>}
                      {c.status === 'pending' && !isPersonal && <Pill color="#a05a00" bg="#fff4e1">pending reply</Pill>}
                    </div>
                  </div>
                  {c.unread_count > 0 && <div style={{ minWidth: 18, height: 18, borderRadius: 9, background: '#1a1814', color: '#d4af37', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, fontWeight: 700, padding: '0 5px', flexShrink: 0 }}>{c.unread_count}</div>}
                </div>
              );
            })}
          </div>
        </div>

        {/* Right */}
        <div style={{ background: '#fff', border: '1px solid #e8e2d4', borderRadius: 6, overflow: 'auto', padding: 20 }}>
          {selected
            ? <ContactDetail contact={selected} threadMsgs={[...messages].reverse()} loadingMsgs={loadingMsgs} onSetCategory={onSetCategory} onUpdateContact={onUpdateContact} />
            : <div style={{ height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#999', fontSize: 13 }}>Select a contact to view details and thread</div>}
        </div>
      </div>
    </div>
  );
}

function ContactDetail({ contact, threadMsgs, loadingMsgs, onSetCategory, onUpdateContact }) {
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ designation: '', company: '', region: '', preferred_form: '', bio: '', notes: '' });
  useEffect(() => { setForm({ designation: contact.designation || '', company: contact.company || '', region: contact.region || '', preferred_form: contact.preferred_form || '', bio: contact.bio || '', notes: contact.notes || '' }); setEditing(false); }, [contact.id]);

  const saveAll = async () => {
    const updates = {};
    for (const [k, v] of Object.entries(form)) { if (v !== (contact[k] || '')) updates[k] = v; }
    if (Object.keys(updates).length) await onUpdateContact(contact.id, updates);
    setEditing(false);
  };

  return (
    <>
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, paddingBottom: 16, borderBottom: '1px solid #f0ede6', marginBottom: 16 }}>
        <Avatar name={contact.name} size={52} />
        <div style={{ flex: 1 }}>
          <div style={{ fontFamily: "'Fraunces',serif", fontSize: 20, fontWeight: 600, display: 'flex', alignItems: 'center' }}>{contact.name}<TagBadge tag={contact.tag} /></div>
          <div style={{ fontSize: 11, color: '#6a6358', marginTop: 3, fontFamily: 'JetBrains Mono,monospace' }}>
            {contact.number}{contact.company && ` · ${contact.designation || ''} @ ${contact.company}`}{contact.region && ` · ${contact.region}`}
          </div>
        </div>
        <button onClick={() => setEditing(!editing)} style={{ padding: '6px 14px', border: '1px solid #e8e2d4', borderRadius: 5, fontSize: 11, background: editing ? '#1a1814' : '#fff', color: editing ? '#d4af37' : '#6a6358' }}>{editing ? 'Cancel' : 'Edit'}</button>
      </div>

      {editing && (
        <div style={{ background: '#faf8f3', border: '1px solid #e8e2d4', borderRadius: 6, padding: 14, marginBottom: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 10 }}>
            {[['designation', 'Role'], ['company', 'Company'], ['region', 'Region'], ['preferred_form', 'Address as']].map(([k, label]) => (
              <div key={k}>
                <div style={{ fontSize: 9, textTransform: 'uppercase', letterSpacing: 1, opacity: 0.55, marginBottom: 4 }}>{label}</div>
                <input value={form[k]} onChange={e => setForm(f => ({ ...f, [k]: e.target.value }))} style={{ width: '100%', padding: '7px 10px', border: '1px solid #d8d2c5', borderRadius: 4, fontSize: 12 }} />
              </div>
            ))}
          </div>
          {[['bio', 'Background'], ['notes', 'Private notes']].map(([k, label]) => (
            <div key={k} style={{ marginBottom: 10 }}>
              <div style={{ fontSize: 9, textTransform: 'uppercase', letterSpacing: 1, opacity: 0.55, marginBottom: 4 }}>{label}</div>
              <textarea value={form[k]} onChange={e => setForm(f => ({ ...f, [k]: e.target.value }))} rows={2} style={{ width: '100%', padding: '7px 10px', border: '1px solid #d8d2c5', borderRadius: 4, fontSize: 12, resize: 'vertical' }} />
            </div>
          ))}
          <button onClick={saveAll} style={{ padding: '7px 16px', border: 'none', borderRadius: 5, background: '#1a1814', color: '#d4af37', fontSize: 11, fontWeight: 700 }}>✓ Save</button>
        </div>
      )}

      {/* Category */}
      <div style={{ background: '#faf8f3', border: '1px solid #e8e2d4', borderRadius: 6, padding: 14, marginBottom: 10 }}>
        <div style={{ fontSize: 9, textTransform: 'uppercase', letterSpacing: 1.5, fontWeight: 600, opacity: 0.55, marginBottom: 10 }}>
          {contact.category == null ? '⚠️ Uncategorized — pick a category' : 'Category'}
        </div>
        <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
          {[['official', '💼 Official', contact.category === 'official', '#1a1814', '#d4af37'], ['personal', '❤️ Personal', contact.category === 'personal', '#a06060', '#fff']].map(([cat, label, active, bg, fg]) => (
            <button key={cat} onClick={() => onSetCategory(contact.id, cat)}
              style={{ padding: '7px 16px', borderRadius: 5, border: '1px solid', fontSize: 12, fontWeight: 500, background: active ? bg : '#fff', color: active ? fg : '#6a6358', borderColor: active ? bg : '#d8d2c5' }}>
              {label}
            </button>
          ))}
          <button onClick={() => onSetCategory(contact.id, null)} style={{ padding: '7px 10px', borderRadius: 5, border: '1px solid #d8d2c5', background: 'transparent', color: '#999', fontSize: 12 }}>✕</button>
        </div>
        <div style={{ fontSize: 11, color: '#6a6358' }}>
          {contact.category == null && '⚠ Pick a category. Official = AI suggestions. Personal = hidden silently.'}
          {contact.category === 'official' && '✓ Official — AI reply suggestions active.'}
          {contact.category === 'personal' && '🔕 Personal — messages logged silently, no AI.'}
        </div>
      </div>

      {/* Priority */}
      {contact.category === 'official' && (
        <div style={{ background: '#faf8f3', border: '1px solid #e8e2d4', borderRadius: 6, padding: 14, marginBottom: 10 }}>
          <div style={{ fontSize: 9, textTransform: 'uppercase', letterSpacing: 1.5, fontWeight: 600, opacity: 0.55, marginBottom: 8 }}>Priority tier</div>
          <div style={{ display: 'flex', gap: 8 }}>
            {['VVIP', 'Important', 'Normal'].map(t => (
              <button key={t} onClick={() => onUpdateContact(contact.id, { tag: t })}
                style={{ padding: '7px 14px', borderRadius: 5, border: '1px solid', fontSize: 12, fontWeight: 500, background: contact.tag === t ? '#1a1814' : '#fff', color: contact.tag === t ? '#d4af37' : '#6a6358', borderColor: contact.tag === t ? '#1a1814' : '#d8d2c5' }}>
                {t}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Thread */}
      <div style={{ marginTop: 16 }}>
        <div style={{ fontSize: 9, textTransform: 'uppercase', letterSpacing: 1.5, fontWeight: 600, opacity: 0.55, marginBottom: 12 }}>
          Message thread (last 90 days){contact.category === 'personal' && ' — personal'}
        </div>
        {loadingMsgs ? (
          <div style={{ textAlign: 'center', padding: 20, color: '#999', fontSize: 12 }}>Loading…</div>
        ) : threadMsgs.length === 0 ? (
          <div style={{ textAlign: 'center', padding: 20, color: '#bbb', fontSize: 12, fontStyle: 'italic' }}>No messages in the last 90 days. Messages will appear as they arrive.</div>
        ) : threadMsgs.map(m => (
          <div key={m.id} style={{ maxWidth: '80%', padding: '9px 13px', marginBottom: 6, background: m.direction === 'incoming' ? '#f5f1e8' : '#1a1814', color: m.direction === 'incoming' ? '#1a1814' : '#faf8f3', borderRadius: m.direction === 'incoming' ? '12px 12px 12px 2px' : '12px 12px 2px 12px', fontSize: 13, lineHeight: 1.5, marginLeft: m.direction === 'outgoing' ? 'auto' : 0 }}>
            {m.body}
            <div style={{ fontSize: 9, opacity: 0.4, marginTop: 4, textAlign: m.direction === 'outgoing' ? 'right' : 'left' }}>{fmtTime(m.timestamp)}</div>
          </div>
        ))}
      </div>
    </>
  );
}

// ─── VVIP VIEW ────────────────────────────────────────────────────────────────
function VVIPView({ contacts, onUpdateContact }) {
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState(null);
  const [brief, setBrief] = useState('');
  const [briefLoading, setBriefLoading] = useState(false);
  const [webQuery, setWebQuery] = useState('');
  const [webResults, setWebResults] = useState([]);
  const [webLoading, setWebLoading] = useState(false);
  const [editNotes, setEditNotes] = useState(false);
  const [notes, setNotes] = useState('');
  const [replyOptions, setReplyOptions] = useState([]);
  const [replyLoading, setReplyLoading] = useState(false);
  const [selectedReply, setSelectedReply] = useState(0);
  useEffect(() => { if (selected) { setNotes(selected.notes || ''); setReplyOptions([]); } }, [selected?.id]);

  const loadReplyOptions = async () => {
    if (!selected) return;
    setReplyLoading(true);
    const res = await fetch(`/api/contacts/${selected.id}/reply-options`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ context: brief, webResults })
    });
    const data = await res.json().catch(() => ({}));
    setReplyOptions(data.options || []);
    setSelectedReply(0);
    setReplyLoading(false);
  };

  const vvips = contacts.filter(c => c.tag === 'VVIP' || c.tag === 'Important');
  const filtered = search.trim() ? vvips.filter(c => [c.name, c.company, c.region, c.designation, c.number].some(f => f?.toLowerCase().includes(search.toLowerCase()))) : vvips;

  const loadBrief = async (contact, apifyData = null) => {
    setSelected(contact); setBrief(''); setBriefLoading(true);
    const res = await fetch(`/api/contacts/${contact.id}/brief`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ apifyData }) });
    const data = await res.json().catch(() => ({}));
    setBrief(data.brief || 'No brief generated.'); setBriefLoading(false);
  };

  const searchWeb = async () => {
    if (!webQuery.trim()) return;
    setWebLoading(true); setWebResults([]);
    const res = await fetch('/api/search/person', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query: webQuery }) });
    const data = await res.json().catch(() => ({}));
    setWebResults(data.results || []); setWebLoading(false);
  };

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '300px 1fr', gap: 10, height: 'calc(100vh - 100px)' }}>
      <div style={{ background: '#fff', border: '1px solid #e8e2d4', borderRadius: 6, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <div style={{ padding: '12px 14px', borderBottom: '1px solid #e8e2d4' }}>
          <div style={{ fontSize: 9, letterSpacing: 1.5, textTransform: 'uppercase', fontWeight: 600, opacity: 0.55, marginBottom: 8 }}>VVIP & Important ({vvips.length})</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, background: '#faf8f3', border: '1px solid #e8e2d4', borderRadius: 4, padding: '6px 10px' }}>
            <span style={{ opacity: 0.4 }}>🔍</span>
            <input placeholder="Name, company, region…" value={search} onChange={e => setSearch(e.target.value)} style={{ border: 'none', background: 'transparent', flex: 1, fontSize: 12 }} />
          </div>
        </div>
        <div style={{ flex: 1, overflowY: 'auto' }}>
          {filtered.length === 0 && <div style={{ padding: 20, textAlign: 'center', color: '#999', fontSize: 12 }}>No VVIP contacts yet. Mark contacts as VVIP in Contacts tab.</div>}
          {filtered.map(c => (
            <div key={c.id} onClick={() => loadBrief(c)}
              style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '11px 14px', borderBottom: '1px solid #f0ede6', cursor: 'pointer', background: selected?.id === c.id ? '#f5f1e8' : 'transparent', borderLeft: selected?.id === c.id ? '3px solid #d4af37' : '3px solid transparent', paddingLeft: selected?.id === c.id ? 11 : 14 }}>
              <Avatar name={c.name} size={36} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center' }}><span style={{ fontWeight: 600, fontSize: 13 }}>{c.name}</span><TagBadge tag={c.tag} /></div>
                <div style={{ fontSize: 11, color: '#999', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{[c.designation, c.company, c.region].filter(Boolean).join(' · ') || c.number}</div>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div style={{ background: '#fff', border: '1px solid #e8e2d4', borderRadius: 6, overflow: 'auto', padding: 22 }}>
        {selected ? (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: 14, paddingBottom: 18, borderBottom: '1px solid #f0ede6', marginBottom: 20 }}>
              <Avatar name={selected.name} size={52} />
              <div style={{ flex: 1 }}>
                <div style={{ fontFamily: "'Fraunces',serif", fontSize: 20, fontWeight: 600, display: 'flex', alignItems: 'center' }}>{selected.name}<TagBadge tag={selected.tag} /></div>
                <div style={{ fontSize: 11, color: '#6a6358', marginTop: 3 }}>{[selected.designation, selected.company, selected.region].filter(Boolean).join(' · ')}</div>
                {selected.preferred_form && <div style={{ fontSize: 11, color: '#6a6358', marginTop: 2, fontStyle: 'italic' }}>Address as: "{selected.preferred_form}"</div>}
              </div>
              <button onClick={() => loadBrief(selected, webResults.length > 0 ? webResults : null)} style={{ padding: '6px 14px', border: '1px solid #e8e2d4', borderRadius: 5, fontSize: 11, background: '#fff', color: '#6a6358', display: 'flex', alignItems: 'center', gap: 5 }}>
                <span style={{ display: 'inline-block', animation: briefLoading ? 'spin 1s linear infinite' : 'none' }}>↻</span> {briefLoading ? 'Generating…' : 'Refresh brief'}
              </button>
            </div>

            <div style={{ background: 'linear-gradient(135deg,#1a1814,#252118)', borderRadius: 8, padding: 20, marginBottom: 20 }}>
              <div style={{ fontSize: 9, letterSpacing: 1.5, textTransform: 'uppercase', color: '#d4af37', fontWeight: 700, marginBottom: 10 }}>AI INTELLIGENCE BRIEF</div>
              {briefLoading ? <div style={{ color: 'rgba(250,248,243,0.4)', fontSize: 13, fontStyle: 'italic' }}>Generating brief…</div>
                : brief ? <div style={{ color: '#faf8f3', fontSize: 13, lineHeight: 1.8 }}>{brief}</div>
                : <div style={{ color: 'rgba(250,248,243,0.4)', fontSize: 13 }}>Click "Refresh brief" to generate an AI summary.</div>}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 10, marginBottom: 20 }}>
              {[{ label: 'Last contact', val: fmtTime(selected.last_contact_at) }, { label: 'Category', val: selected.category || 'Uncategorized' }, { label: 'Cadence', val: `${selected.cadence_days || 7} days` }].map(({ label, val }) => (
                <div key={label} style={{ background: '#faf8f3', border: '1px solid #e8e2d4', borderRadius: 6, padding: '12px 14px' }}>
                  <div style={{ fontSize: 9, textTransform: 'uppercase', letterSpacing: 1.2, opacity: 0.55, marginBottom: 4 }}>{label}</div>
                  <div style={{ fontWeight: 600, fontSize: 15, fontFamily: "'Fraunces',serif" }}>{val}</div>
                </div>
              ))}
            </div>

            {/* Web search */}
            <div style={{ background: '#faf8f3', border: '1px solid #e8e2d4', borderRadius: 6, padding: 14, marginBottom: 16 }}>
              <div style={{ fontSize: 9, textTransform: 'uppercase', letterSpacing: 1.5, fontWeight: 600, opacity: 0.55, marginBottom: 10 }}>🌐 Web Search (Apify)</div>
              <div style={{ display: 'flex', gap: 8, marginBottom: webResults.length > 0 ? 10 : 0 }}>
                <input value={webQuery} onChange={e => setWebQuery(e.target.value)} onKeyDown={e => e.key === 'Enter' && searchWeb()} placeholder={`"${selected.name}" LinkedIn company news…`}
                  style={{ flex: 1, padding: '8px 12px', border: '1px solid #d8d2c5', borderRadius: 5, fontSize: 12 }} />
                <button onClick={searchWeb} disabled={webLoading || !webQuery.trim()}
                  style={{ padding: '8px 16px', border: 'none', borderRadius: 5, background: '#1a1814', color: '#d4af37', fontSize: 11, fontWeight: 600 }}>{webLoading ? 'Searching…' : 'Search'}</button>
              </div>
              {webResults.length > 0 && (
                <>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 10 }}>
                    {webResults.map((r, i) => (
                      <a key={i} href={r.url} target="_blank" rel="noreferrer" style={{ padding: '8px 12px', background: '#fff', border: '1px solid #e8e2d4', borderRadius: 5, textDecoration: 'none', color: 'inherit', display: 'block' }}>
                        <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 2 }}>{r.title}</div>
                        <div style={{ fontSize: 11, color: '#6a6358', lineHeight: 1.5 }}>{(r.description || '').slice(0, 120)}…</div>
                        <div style={{ fontSize: 9, color: '#bbb', marginTop: 4 }}>{(r.url || '').slice(0, 60)}</div>
                      </a>
                    ))}
                  </div>
                  <button onClick={() => loadBrief(selected, webResults)} style={{ width: '100%', padding: '8px', border: '1px solid #d4af37', borderRadius: 5, background: 'rgba(212,175,55,0.08)', color: '#a05a00', fontSize: 11, fontWeight: 600 }}>
                    ✦ Use web results to enrich AI brief
                  </button>
                </>
              )}
            </div>

            {/* AI Reply Options */}
            <div style={{ background: '#faf8f3', border: '1px solid #e8e2d4', borderRadius: 6, padding: 14, marginBottom: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                <div style={{ fontSize: 9, textTransform: 'uppercase', letterSpacing: 1.5, fontWeight: 600, opacity: 0.55 }}>💬 Smart Reply Options</div>
                <button onClick={loadReplyOptions} disabled={replyLoading}
                  style={{ padding: '4px 12px', border: '1px solid #d4af37', borderRadius: 4, fontSize: 11, background: 'rgba(212,175,55,0.08)', color: '#a05a00', fontWeight: 600 }}>
                  {replyLoading ? '↻ Generating…' : '✦ Generate Reply Options'}
                </button>
              </div>
              {replyOptions.length === 0 && !replyLoading && (
                <div style={{ fontSize: 12, color: '#bbb', fontStyle: 'italic' }}>
                  Click Generate to get 3 smart reply options based on their profile, AI brief, and web search results.
                </div>
              )}
              {replyLoading && <div style={{ fontSize: 12, color: '#999', fontStyle: 'italic' }}>Generating contextual replies…</div>}
              {replyOptions.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {replyOptions.map((opt, i) => (
                    <div key={i} onClick={() => setSelectedReply(i)}
                      style={{ padding: '10px 12px', border: `1.5px solid ${selectedReply === i ? '#1a1814' : '#e8e2d4'}`, borderRadius: 6, fontSize: 13, background: selectedReply === i ? '#f5f1e8' : '#fff', cursor: 'pointer', lineHeight: 1.6, position: 'relative' }}>
                      <span style={{ fontSize: 9, fontWeight: 700, color: '#d4af37', marginRight: 8 }}>#{i + 1}</span>{opt}
                      <button onClick={async (e) => { e.stopPropagation(); await navigator.clipboard.writeText(opt); alert('Copied!'); }}
                        style={{ position: 'absolute', top: 6, right: 6, padding: '2px 8px', border: '1px solid #e8e2d4', borderRadius: 3, fontSize: 9, background: '#fff', color: '#999' }}>
                        Copy
                      </button>
                    </div>
                  ))}
                  <div style={{ fontSize: 10, color: '#bbb', marginTop: 4, fontStyle: 'italic' }}>Click Copy to paste into WhatsApp, or use Approve & Send on the Board</div>
                </div>
              )}
            </div>

            {/* Notes */}
            <div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                <div style={{ fontSize: 9, textTransform: 'uppercase', letterSpacing: 1.5, fontWeight: 600, opacity: 0.55 }}>Private notes</div>
                {!editNotes
                  ? <button onClick={() => setEditNotes(true)} style={{ padding: '4px 12px', border: '1px solid #e8e2d4', borderRadius: 4, fontSize: 11, background: '#fff', color: '#6a6358' }}>Edit</button>
                  : <button onClick={async () => { await onUpdateContact(selected.id, { notes }); setEditNotes(false); }} style={{ padding: '4px 12px', border: 'none', borderRadius: 4, fontSize: 11, background: '#1a1814', color: '#d4af37', fontWeight: 600 }}>✓ Save</button>}
              </div>
              {editNotes
                ? <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={4} style={{ width: '100%', padding: '10px 12px', border: '1px solid #d8d2c5', borderRadius: 5, fontSize: 13, resize: 'vertical', lineHeight: 1.6 }} />
                : <div style={{ background: '#faf8f3', border: '1px solid #e8e2d4', borderRadius: 5, padding: '12px 14px', fontSize: 13, color: '#3a3530', minHeight: 64, lineHeight: 1.7 }}>
                    {selected.notes || <span style={{ color: '#bbb', fontStyle: 'italic' }}>No notes yet. Click Edit to add context.</span>}
                  </div>}
            </div>
          </>
        ) : (
          <div style={{ height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: '#999' }}>
            <div style={{ fontSize: 48, marginBottom: 12 }}>⭐</div>
            <div style={{ fontFamily: "'Fraunces',serif", fontSize: 18, marginBottom: 6 }}>VVIP Intelligence</div>
            <div style={{ fontSize: 12 }}>Select a contact for their intelligence brief</div>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── LIVE VIEW ────────────────────────────────────────────────────────────────
function LiveView({ pending, boardStats, contacts, conversations, onReload }) {
  const [now, setNow] = useState(new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 30000); return () => clearInterval(t); }, []);
  useEffect(() => { const t = setInterval(onReload, 30000); return () => clearInterval(t); }, [onReload]);
  const timeStr = now.toLocaleTimeString('en-AE', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Dubai' });
  const dateStr = now.toLocaleDateString('en-AE', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Dubai' });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ background: '#1a1814', borderRadius: 8, padding: '18px 24px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div>
          <div style={{ fontFamily: "'Fraunces',serif", fontSize: 40, fontWeight: 600, color: '#d4af37', lineHeight: 1 }}>{timeStr}</div>
          <div style={{ fontSize: 12, color: 'rgba(250,248,243,0.5)', marginTop: 4 }}>{dateStr} · Dubai</div>
        </div>
        <div style={{ display: 'flex', gap: 28 }}>
          {[
            { label: 'Pending', val: boardStats.total, color: boardStats.total > 0 ? '#f87171' : '#4ade80' },
            { label: 'VVIP', val: boardStats.vvip, color: '#d4af37' },
            { label: 'Important', val: boardStats.important, color: '#fb923c' },
            { label: 'Drafts', val: boardStats.drafted, color: '#a78bfa' },
          ].map(({ label, val, color }) => (
            <div key={label} style={{ textAlign: 'center' }}>
              <div style={{ fontSize: 36, fontWeight: 700, color, fontFamily: "'Fraunces',serif" }}>{val}</div>
              <div style={{ fontSize: 10, color: 'rgba(250,248,243,0.4)', letterSpacing: 1.2, textTransform: 'uppercase' }}>{label}</div>
            </div>
          ))}
        </div>
      </div>

      {pending.length === 0 ? (
        <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 8, padding: '40px 24px', textAlign: 'center' }}>
          <div style={{ fontSize: 48, marginBottom: 8 }}>✓</div>
          <div style={{ fontFamily: "'Fraunces',serif", fontSize: 22, color: '#166534' }}>Inbox Zero</div>
          <div style={{ fontSize: 13, color: '#4ade80', marginTop: 6 }}>No pending replies — MD is all caught up</div>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(360px,1fr))', gap: 12 }}>
          {pending.slice(0, 8).map(reply => {
            const c = reply.conversations?.contacts;
            if (!c) return null;
            return (
              <div key={reply.id} style={{ background: '#fff', border: '1px solid #e8e2d4', borderLeft: `4px solid ${c.tag === 'VVIP' ? '#d4af37' : c.tag === 'Important' ? '#e8a020' : '#3a9a4a'}`, borderRadius: 6, padding: 16 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
                  <Avatar name={c.name} size={38} />
                  <div style={{ flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}><span style={{ fontWeight: 600, fontSize: 14 }}>{c.name}</span><TagBadge tag={c.tag} />{reply.status === 'drafted' && <Pill color="#a05a00" bg="#fff4e1">DRAFT</Pill>}</div>
                    <div style={{ fontSize: 11, color: '#999', marginTop: 1 }}>{fmtTime(reply.created_at)}</div>
                  </div>
                </div>
                <div style={{ padding: '8px 12px', background: '#faf8f3', borderLeft: '3px solid #d4af37', fontSize: 13, fontStyle: 'italic', color: '#3a3530', borderRadius: 2, lineHeight: 1.5 }}>
                  "{reply.conversations?.last_message_preview || '…'}"
                </div>
                {reply.suggested_reply && <div style={{ marginTop: 10, fontSize: 12, color: '#6a6358', background: '#f5f1e8', padding: '8px 12px', borderRadius: 4, lineHeight: 1.5 }}>
                  <span style={{ fontSize: 9, color: '#d4af37', fontWeight: 700, display: 'block', marginBottom: 3 }}>SUGGESTED →</span>
                  {reply.suggested_reply}
                </div>}
              </div>
            );
          })}
        </div>
      )}
      {pending.length > 8 && <div style={{ textAlign: 'center', fontSize: 12, color: '#999' }}>+{pending.length - 8} more — switch to Board view to manage all</div>}
    </div>
  );
}

// ─── Message Popup ────────────────────────────────────────────────────────────
// NOTE: Dismiss ONLY closes the popup. The message stays on the Board permanently.
function MsgPopup({ popup, queue, onDismiss, onSent }) {
  const { contact, message, aiReply } = popup;
  const [text, setText] = useState('');
  const [options, setOptions] = useState([]);
  const [selectedOpt, setSelectedOpt] = useState(0);
  const [regenerating, setRegenerating] = useState(false);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    setText(aiReply.suggested_reply || '');
    setOptions(aiReply.options || []);
    setSelectedOpt(0);
  }, [aiReply.id]);

  const regenerate = async () => {
    setRegenerating(true);
    const res = await fetch(`/api/replies/${aiReply.id}/regenerate`, { method: 'POST' });
    const data = await res.json().catch(() => ({}));
    if (data.options?.length) { setOptions(data.options); setText(data.options[0]); setSelectedOpt(0); }
    setRegenerating(false);
  };

  const send = async () => {
    setSending(true);
    const res = await fetch(`/api/replies/${aiReply.id}/send`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ approvedText: text }) });
    if (!res.ok) { alert('Send failed'); setSending(false); return; }
    onSent();
  };

  const saveDraft = async () => {
    await fetch(`/api/replies/${aiReply.id}/draft`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ draftText: text }) });
    onDismiss(); // Close popup, stays on board as draft
  };

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(26,24,20,0.6)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'flex-start', justifyContent: 'flex-end', padding: 24, zIndex: 100, animation: 'fadeIn .2s' }} onClick={onDismiss}>
      <div style={{ width: 460, background: '#fff', borderRadius: 10, boxShadow: '0 24px 60px rgba(0,0,0,0.3)', overflow: 'hidden', animation: 'slideUp .25s' }} onClick={e => e.stopPropagation()}>
        <div style={{ padding: '12px 16px', borderBottom: '1px solid #f0ede6', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#d4af37', animation: 'pulse 1.4s infinite', display: 'inline-block' }} />
            <span style={{ fontFamily: "'Fraunces',serif", fontSize: 14, fontWeight: 600 }}>New message</span>
            <TagBadge tag={contact.tag} />
            {contact.category == null && <Pill color="#5a4a8a" bg="#ede8f5">uncategorized</Pill>}
            {queue.length > 1 && <span style={{ fontSize: 10, color: '#999' }}>+{queue.length - 1} more</span>}
          </div>
          <button onClick={onDismiss} style={{ background: 'none', border: 'none', color: '#999', fontSize: 18 }} title="Close popup (message stays on Board)">✕</button>
        </div>
        <div style={{ padding: '12px 16px', background: '#faf8f3', display: 'flex', alignItems: 'center', gap: 12 }}>
          <Avatar name={contact.name} size={40} />
          <div><div style={{ fontWeight: 600, fontSize: 14 }}>{contact.name}</div><div style={{ fontSize: 11, color: '#999' }}>{contact.number}</div></div>
        </div>
        <div style={{ padding: '14px 20px', fontSize: 14, lineHeight: 1.6, fontStyle: 'italic', color: '#3a3530', borderLeft: '3px solid #d4af37', margin: '0 16px 14px', background: '#fdfbf5', borderRadius: 2 }}>
          "{message.body}"
        </div>
        <div style={{ padding: 16, background: 'linear-gradient(180deg,#1a1814,#252118)', color: '#faf8f3' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
            <span style={{ fontSize: 9, letterSpacing: 1.5, textTransform: 'uppercase', color: '#d4af37', fontWeight: 700 }}>Suggested reply</span>
            <span style={{ fontSize: 9, padding: '2px 7px', background: 'rgba(212,175,55,0.15)', color: '#d4af37', borderRadius: 2, fontFamily: 'JetBrains Mono,monospace' }}>Gemini · {import.meta.env.VITE_GEMINI_MODEL || '2.0 flash'}</span>
          </div>
          {options.length > 1 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginBottom: 10 }}>
              {options.map((opt, i) => (
                <button key={i} onClick={() => { setSelectedOpt(i); setText(opt); }}
                  style={{ textAlign: 'left', padding: '7px 10px', border: `1px solid ${selectedOpt === i ? '#d4af37' : 'rgba(255,255,255,0.1)'}`, borderRadius: 5, fontSize: 12, background: selectedOpt === i ? 'rgba(212,175,55,0.1)' : 'transparent', color: selectedOpt === i ? '#d4af37' : 'rgba(250,248,243,0.6)', lineHeight: 1.5 }}>
                  <span style={{ fontSize: 9, fontWeight: 700, marginRight: 6, opacity: 0.5 }}>#{i + 1}</span>{opt}
                </button>
              ))}
            </div>
          )}
          <textarea value={text} onChange={e => setText(e.target.value)} rows={3}
            style={{ width: '100%', padding: '10px 12px', background: 'rgba(255,255,255,0.05)', color: '#faf8f3', border: '1px solid rgba(212,175,55,0.3)', borderRadius: 5, fontSize: 13, lineHeight: 1.6, resize: 'vertical', marginBottom: 10 }} />
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
            <button onClick={regenerate} disabled={regenerating} style={{ padding: '7px 12px', border: '1px solid rgba(255,255,255,0.2)', borderRadius: 5, fontSize: 11, background: 'transparent', color: 'rgba(250,248,243,0.7)', display: 'flex', alignItems: 'center', gap: 4 }}>
              <span style={{ animation: regenerating ? 'spin 1s linear infinite' : 'none', display: 'inline-block' }}>↻</span>{regenerating ? 'Generating…' : 'Regenerate'}
            </button>
            <button onClick={saveDraft} style={{ padding: '7px 12px', border: '1px solid rgba(255,255,255,0.2)', borderRadius: 5, fontSize: 11, background: 'transparent', color: 'rgba(250,248,243,0.7)' }}>💾 Draft</button>
            <button onClick={onDismiss} style={{ padding: '7px 12px', border: '1px solid rgba(255,255,255,0.2)', borderRadius: 5, fontSize: 11, background: 'transparent', color: 'rgba(250,248,243,0.5)' }} title="Close popup — message stays on Board">Dismiss</button>
            <button onClick={send} disabled={sending || !text.trim()} style={{ padding: '7px 16px', border: 'none', borderRadius: 5, fontSize: 11, fontWeight: 700, letterSpacing: 0.5, textTransform: 'uppercase', background: sending ? '#555' : '#d4af37', color: '#1a1814' }}>
              {sending ? 'Sending…' : '✈ Approve & Send'}
            </button>
          </div>
          <div style={{ marginTop: 8, fontSize: 10, color: 'rgba(250,248,243,0.3)', textAlign: 'center' }}>Dismissing closes this popup — the message stays visible on the Board</div>
        </div>
      </div>
    </div>
  );
}
