import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Briefcase, Heart, Search, Send, RefreshCw, X,
  Check, AlertCircle, Wifi, BellOff, Users, RotateCw,
  BookOpen, Save, Bell, ChevronRight, Star, Info
} from 'lucide-react';
import { supabase } from './supabase.js';
import { styles, TagBadge, Stat, formatTime } from './ui.jsx';

// ─── Views ────────────────────────────────────────────────────────────────────
const VIEWS = { BOARD: 'board', CONTACTS: 'contacts', VVIP: 'vvip' };

export default function Dashboard({ socket }) {
  const [view, setView] = useState(VIEWS.BOARD);
  const [contacts, setContacts] = useState([]);
  const [conversations, setConversations] = useState([]);
  const [messages, setMessages] = useState([]);
  const [pendingReplies, setPendingReplies] = useState([]);
  const [activeFilter, setActiveFilter] = useState('all');
  const [selectedContactId, setSelectedContactId] = useState(null);
  const [search, setSearch] = useState('');
  const [vvipSearch, setVvipSearch] = useState('');
  const [vvipResults, setVvipResults] = useState([]);
  const [selectedVvip, setSelectedVvip] = useState(null);
  const [vvipContext, setVvipContext] = useState('');
  const [vvipContextLoading, setVvipContextLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncCount, setSyncCount] = useState(null);
  const [editingContact, setEditingContact] = useState(null);

  // Popup queue
  const [popupQueue, setPopupQueue] = useState([]);
  const [editingSuggestion, setEditingSuggestion] = useState('');
  const [savingDraft, setSavingDraft] = useState(false);
  const popup = popupQueue[0] || null;

  const dismissPopup = useCallback(() => setPopupQueue(q => q.slice(1)), []);

  useEffect(() => {
    if (popup) setEditingSuggestion(popup.aiReply.suggested_reply || popup.aiReply.draft_reply || '');
  }, [popup?.aiReply?.id]);

  // ── Initial load ─────────────────────────────────────────────────────────
  useEffect(() => {
    if (!supabase) return;
    (async () => {
      const [{ data: c }, { data: cv }] = await Promise.all([
        supabase.from('contacts').select('*').order('updated_at', { ascending: false }),
        supabase.from('conversations').select('*').order('last_message_at', { ascending: false })
      ]);
      setContacts(c || []);
      setConversations(cv || []);
    })();
    loadPendingReplies();
  }, []);

  const loadPendingReplies = async () => {
    const res = await fetch('/api/pending');
    const data = await res.json().catch(() => []);
    setPendingReplies(Array.isArray(data) ? data : []);
  };

  // ── Messages for selected contact ────────────────────────────────────────
  useEffect(() => {
    if (!supabase || !selectedContactId) return;
    setMessages([]);
    supabase
      .from('messages')
      .select('*')
      .eq('contact_id', selectedContactId)
      .order('timestamp', { ascending: false })
      .limit(50)
      .then(({ data }) => setMessages(data || []));
  }, [selectedContactId]);

  // ── Supabase realtime ────────────────────────────────────────────────────
  useEffect(() => {
    if (!supabase) return;
    const channel = supabase.channel('dashboard')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'contacts' },
        p => {
          setContacts(prev => mergeRow(prev, p));
          // If the updated contact is the selected VVIP, refresh it
          if (p.new?.id === selectedVvip?.id) setSelectedVvip(p.new);
        })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'conversations' },
        p => setConversations(prev => mergeRow(prev, p)))
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' },
        p => {
          if (p.new.contact_id === selectedContactId) {
            setMessages(prev => [p.new, ...prev]);
          }
        })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'ai_replies' },
        () => loadPendingReplies())
      .subscribe();
    return () => supabase.removeChannel(channel);
  }, [selectedContactId, selectedVvip?.id]);

  // ── Socket.IO ────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!socket) return;
    const onNewMessage = ({ contact, conversation, message, aiReply }) => {
      if (contact.category === 'personal') return;
      setPopupQueue(q => [...q, { contact, conversation, message, aiReply }]);
      loadPendingReplies();
      if (['VVIP', 'Important'].includes(contact.tag) && Notification.permission === 'granted') {
        new Notification(`📩 ${contact.name}`, { body: message.body, tag: contact.id });
      }
    };
    const onSyncComplete = ({ count }) => {
      setSyncing(false);
      setSyncCount(count);
      if (supabase) {
        Promise.all([
          supabase.from('contacts').select('*').order('updated_at', { ascending: false }),
          supabase.from('conversations').select('*').order('last_message_at', { ascending: false })
        ]).then(([{ data: c }, { data: cv }]) => {
          setContacts(c || []);
          setConversations(cv || []);
        });
      }
    };
    socket.on('new_message', onNewMessage);
    socket.on('sync_complete', onSyncComplete);
    socket.on('contact_created', c => setContacts(prev => prev.find(x => x.id === c.id) ? prev : [c, ...prev]));
    socket.on('contact_updated', c => setContacts(prev => mergeRow(prev, { eventType: 'UPDATE', new: c })));
    socket.on('conversation_updated', cv => setConversations(prev => mergeRow(prev, { eventType: 'UPDATE', new: cv })));
    return () => {
      socket.off('new_message', onNewMessage);
      socket.off('sync_complete', onSyncComplete);
      socket.off('contact_created');
      socket.off('contact_updated');
      socket.off('conversation_updated');
    };
  }, [socket]);

  useEffect(() => {
    if ('Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission();
    }
  }, []);

  // ── VVIP Search ──────────────────────────────────────────────────────────
  useEffect(() => {
    if (!vvipSearch.trim()) { setVvipResults([]); return; }
    const timer = setTimeout(async () => {
      const res = await fetch(`/api/contacts/search?q=${encodeURIComponent(vvipSearch)}`);
      const data = await res.json().catch(() => []);
      setVvipResults(data.filter(c => c.tag === 'VVIP' || c.tag === 'Important'));
    }, 300);
    return () => clearTimeout(timer);
  }, [vvipSearch]);

  const loadVvipContext = async (contact) => {
    setSelectedVvip(contact);
    setVvipContext('');
    setVvipContextLoading(true);
    const res = await fetch(`/api/contacts/${contact.id}/enrich`, { method: 'POST' });
    const data = await res.json().catch(() => ({}));
    setVvipContext(data.context || '');
    setVvipContextLoading(false);
  };

  // ── Actions ──────────────────────────────────────────────────────────────
  const triggerSync = async () => {
    setSyncing(true);
    setSyncCount(null);
    await fetch('/api/sync', { method: 'POST' }).catch(() => setSyncing(false));
  };

  const setCategory = async (contactId, category) => {
    // Optimistic update — updates UI immediately without waiting for server
    setContacts(prev => prev.map(c => c.id === contactId ? { ...c, category } : c));
    await fetch(`/api/contacts/${contactId}/category`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category })
    });
  };

  const updateTag = async (contactId, tag) => {
    setContacts(prev => prev.map(c => c.id === contactId ? { ...c, tag } : c));
    await fetch(`/api/contacts/${contactId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tag })
    });
  };

  const saveContactField = async (contactId, field, value) => {
    setContacts(prev => prev.map(c => c.id === contactId ? { ...c, [field]: value } : c));
    await fetch(`/api/contacts/${contactId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ [field]: value })
    });
  };

  const approveAndSend = async () => {
    if (!popup) return;
    const res = await fetch(`/api/replies/${popup.aiReply.id}/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ approvedText: editingSuggestion })
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      alert(`Send failed: ${err.error || res.status}`);
      return;
    }
    dismissPopup();
    loadPendingReplies();
  };

  const saveDraft = async () => {
    if (!popup) return;
    setSavingDraft(true);
    await fetch(`/api/replies/${popup.aiReply.id}/draft`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ draftText: editingSuggestion })
    });
    setSavingDraft(false);
    dismissPopup();
    loadPendingReplies();
  };

  const regenerate = async () => {
    if (!popup) return;
    const res = await fetch(`/api/replies/${popup.aiReply.id}/regenerate`, { method: 'POST' });
    if (!res.ok) return;
    const { suggested_reply } = await res.json();
    setEditingSuggestion(suggested_reply);
  };

  const handleDismiss = async () => {
    if (!popup) return;
    await fetch(`/api/replies/${popup.aiReply.id}/dismiss`, { method: 'POST' }).catch(() => {});
    dismissPopup();
    loadPendingReplies();
  };

  const sendDraftedReply = async (reply) => {
    const text = reply.draft_reply || reply.suggested_reply;
    const res = await fetch(`/api/replies/${reply.id}/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ approvedText: text })
    });
    if (!res.ok) { alert('Send failed'); return; }
    loadPendingReplies();
  };

  // ── Derived state ────────────────────────────────────────────────────────
  const allRows = conversations
    .map(c => ({ ...c, contact: contacts.find(x => x.id === c.contact_id) }))
    .filter(c => c.contact)
    .filter(c => {
      if (activeFilter === 'official') return c.contact.category === 'official';
      if (activeFilter === 'personal') return c.contact.category === 'personal';
      if (activeFilter === 'uncategorized') return c.contact.category == null;
      if (activeFilter === 'vvip') return c.contact.tag === 'VVIP';
      if (activeFilter === 'important') return c.contact.tag === 'Important';
      if (activeFilter === 'pending') return c.status === 'pending' && c.contact.category !== 'personal';
      if (activeFilter === 'done') return c.status === 'done';
      return true;
    })
    .filter(c => {
      if (!search) return true;
      const q = search.toLowerCase();
      return (c.contact.name || '').toLowerCase().includes(q) ||
        (c.contact.number || '').includes(q) ||
        (c.contact.company || '').toLowerCase().includes(q);
    })
    .sort((a, b) => new Date(b.last_message_at || 0) - new Date(a.last_message_at || 0));

  const stats = {
    all: conversations.length,
    pending: pendingReplies.length,
    uncategorized: contacts.filter(c => c.category == null).length,
    vvip: contacts.filter(c => c.tag === 'VVIP' && c.category !== 'personal').length,
    personal: contacts.filter(c => c.category === 'personal').length,
    official: contacts.filter(c => c.category === 'official').length,
  };

  const selectedContact = contacts.find(c => c.id === selectedContactId);
  const threadMsgs = [...messages].reverse();

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <div style={styles.root}>

      {/* ── Header ── */}
      <header style={styles.header}>
        <div style={styles.logo}>
          <div style={styles.logoMark}>MD</div>
          <div>
            <div style={styles.logoTitle}>MD Console</div>
            <div style={styles.logoSub}>WhatsApp Assistant</div>
          </div>
        </div>

        {/* Nav tabs */}
        <div style={{ display: 'flex', gap: 4, marginLeft: 16 }}>
          {[
            { id: VIEWS.BOARD, label: '📋 Board', badge: stats.pending },
            { id: VIEWS.CONTACTS, label: '👥 Contacts' },
            { id: VIEWS.VVIP, label: '⭐ VVIP Intel' },
          ].map(tab => (
            <button key={tab.id} onClick={() => setView(tab.id)}
              style={{
                ...styles.filterPill,
                ...(view === tab.id ? styles.filterPillActive : {}),
                position: 'relative', padding: '7px 14px'
              }}>
              {tab.label}
              {tab.badge > 0 && (
                <span style={{
                  position: 'absolute', top: -4, right: -4,
                  background: '#c64545', color: '#fff',
                  borderRadius: '50%', width: 16, height: 16,
                  fontSize: 9, display: 'flex', alignItems: 'center', justifyContent: 'center',
                  fontWeight: 700
                }}>{tab.badge}</span>
              )}
            </button>
          ))}
        </div>

        <div style={styles.statusPill}>
          <span style={{ ...styles.statusDot, background: '#3a9a4a' }} />
          <Wifi size={13} />
          <span>Connected</span>
        </div>

        <button onClick={triggerSync} disabled={syncing}
          style={{ ...styles.catBtn, fontSize: 11, padding: '6px 12px' }}>
          <RotateCw size={13} style={{ animation: syncing ? 'spin 1s linear infinite' : 'none' }} />
          {syncing ? 'Syncing…' : syncCount != null ? `Synced ${syncCount}` : 'Sync'}
        </button>

        <div style={styles.headerStats}>
          <Stat label="Pending" value={stats.pending} accent={stats.pending > 0 ? '#c64545' : undefined} />
          <Stat label="Uncat." value={stats.uncategorized} accent="#8a7cc7" />
          <Stat label="Official" value={stats.official} accent="#3a7a4a" />
          <Stat label="VVIP" value={stats.vvip} accent="#d4af37" />
          <Stat label="Personal" value={stats.personal} muted />
        </div>
      </header>

      {/* ══════════════════════════════════════════════════════════════════════
          VIEW: BOARD — unacknowledged messages
      ══════════════════════════════════════════════════════════════════════ */}
      {view === VIEWS.BOARD && (
        <div style={{ padding: '0 0 24px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
            <div style={{ fontSize: 11, letterSpacing: 1.5, textTransform: 'uppercase', opacity: 0.55, fontWeight: 600 }}>
              Unacknowledged · {pendingReplies.length}
            </div>
            <button onClick={loadPendingReplies} style={{ ...styles.catBtn, padding: '4px 10px', fontSize: 11 }}>
              <RefreshCw size={11} /> Refresh
            </button>
          </div>

          {pendingReplies.length === 0 ? (
            <div style={{ ...styles.emptyState, padding: 40, fontSize: 14 }}>
              <Check size={32} style={{ opacity: 0.3, marginBottom: 8, display: 'block', margin: '0 auto 8px' }} />
              All clear — no pending replies
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {pendingReplies.map(reply => {
                const contact = reply.conversations?.contacts;
                if (!contact) return null;
                const isDraft = reply.status === 'drafted';
                return (
                  <div key={reply.id} style={{
                    background: '#fff', border: `1px solid ${isDraft ? '#e8c891' : '#e8e2d4'}`,
                    borderLeft: `4px solid ${isDraft ? '#d4af37' : contact.tag === 'VVIP' ? '#d4af37' : contact.tag === 'Important' ? '#a05a00' : '#3a7a4a'}`,
                    borderRadius: 6, padding: 16,
                    boxShadow: '0 1px 4px rgba(0,0,0,0.04)'
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
                      <div style={styles.avatar(contact.name || '?', 36)}>
                        {(contact.name || '?').charAt(0).toUpperCase()}
                      </div>
                      <div style={{ flex: 1 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span style={{ fontWeight: 600, fontSize: 14 }}>{contact.name}</span>
                          <TagBadge tag={contact.tag} />
                          {isDraft && <span style={{ fontSize: 10, background: '#fff4e1', color: '#a05a00', padding: '2px 6px', borderRadius: 3, fontWeight: 600 }}>DRAFT SAVED</span>}
                          {contact.category == null && <span style={styles.uncatBadge}>uncategorized</span>}
                        </div>
                        <div style={{ fontSize: 11, opacity: 0.5, marginTop: 2, fontFamily: 'JetBrains Mono, monospace' }}>
                          {contact.number} · {formatTime(reply.created_at)}
                        </div>
                      </div>
                      <button onClick={() => { setView(VIEWS.CONTACTS); setSelectedContactId(contact.id); }}
                        style={{ ...styles.catBtn, padding: '4px 10px', fontSize: 11 }}>
                        View thread <ChevronRight size={11} />
                      </button>
                    </div>

                    {/* Incoming message */}
                    <div style={{ padding: '10px 14px', background: '#faf8f3', borderLeft: '3px solid #d4af37', borderRadius: 2, fontSize: 13, fontStyle: 'italic', color: '#3a3530', marginBottom: 10 }}>
                      "{reply.conversations?.last_message_preview || '…'}"
                    </div>

                    {/* Suggested / draft reply */}
                    <BoardReplyEditor
                      reply={reply}
                      onSend={() => sendDraftedReply(reply)}
                      onDismiss={async () => {
                        await fetch(`/api/replies/${reply.id}/dismiss`, { method: 'POST' });
                        loadPendingReplies();
                      }}
                    />
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════════════
          VIEW: CONTACTS
      ══════════════════════════════════════════════════════════════════════ */}
      {view === VIEWS.CONTACTS && (
        <>
          {/* Filter bar */}
          <div style={styles.filterBar}>
            <div style={styles.filterPills}>
              {[
                { id: 'all', label: `All (${stats.all})` },
                { id: 'uncategorized', label: `Uncat. (${stats.uncategorized})` },
                { id: 'official', label: `Official (${stats.official})` },
                { id: 'personal', label: `Personal (${stats.personal})` },
                { id: 'vvip', label: 'VVIP' },
                { id: 'important', label: 'Important' },
                { id: 'pending', label: `Pending (${stats.pending})` },
                { id: 'done', label: 'Done' },
              ].map(f => (
                <button key={f.id} onClick={() => setActiveFilter(f.id)}
                  style={{ ...styles.filterPill, ...(activeFilter === f.id ? styles.filterPillActive : {}) }}>
                  {f.label}
                </button>
              ))}
            </div>
            <div style={styles.searchBox}>
              <Search size={14} style={{ opacity: 0.5 }} />
              <input placeholder="Search name, number, company…"
                value={search} onChange={e => setSearch(e.target.value)}
                style={styles.searchInput} />
            </div>
          </div>

          <main style={styles.main}>
            {/* Left panel */}
            <aside style={styles.leftPanel}>
              <div style={styles.panelHeader}>
                <Users size={14} /><span>Contacts · {allRows.length}</span>
              </div>
              <div style={styles.convList}>
                {allRows.length === 0 && (
                  <div style={styles.emptyState}>
                    {contacts.length === 0 ? 'No contacts. Sync or wait for a message.' : 'No matches.'}
                  </div>
                )}
                {allRows.map(c => {
                  const isActive = c.contact.id === selectedContactId;
                  const isPersonal = c.contact.category === 'personal';
                  const isUncategorized = c.contact.category == null;
                  return (
                    <div key={c.contact.id} onClick={() => setSelectedContactId(c.contact.id)}
                      style={{ ...styles.convRow, ...(isActive ? styles.convRowActive : {}), opacity: isPersonal ? 0.5 : 1 }}>
                      <div style={styles.avatar(c.contact.name || '?')}>
                        {(c.contact.name || '?').charAt(0).toUpperCase()}
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={styles.convTop}>
                          <span style={styles.convName}>{c.contact.name || c.contact.number}</span>
                          <TagBadge tag={c.contact.tag} />
                        </div>
                        <div style={styles.convMeta}>
                          <span>{c.contact.number}</span><span>·</span>
                          <span>{formatTime(c.last_message_at)}</span>
                        </div>
                        {c.last_message_preview && (
                          <div style={{ fontSize: 11, color: '#6a6358', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 260 }}>
                            {c.last_message_preview}
                          </div>
                        )}
                        <div style={{ display: 'flex', gap: 4, marginTop: 3, flexWrap: 'wrap' }}>
                          {isUncategorized && <span style={styles.uncatBadge}>needs categorizing</span>}
                          {isPersonal && <span style={{ ...styles.uncatBadge, background: '#fde8e8', color: '#a06060' }}>personal</span>}
                          {c.contact.category === 'official' && <span style={{ ...styles.uncatBadge, background: '#e8f5e8', color: '#3a6a3a' }}>official</span>}
                          {c.status === 'pending' && c.contact.category !== 'personal' && <span style={{ ...styles.uncatBadge, background: '#fff4e1', color: '#a05a00' }}>pending</span>}
                        </div>
                      </div>
                      {c.unread_count > 0 && <div style={styles.unreadDot}>{c.unread_count}</div>}
                    </div>
                  );
                })}
              </div>
            </aside>

            {/* Right panel */}
            <section style={styles.rightPanel}>
              {selectedContact ? (
                <ContactDetail
                  contact={selectedContact}
                  threadMsgs={threadMsgs}
                  onSetCategory={setCategory}
                  onUpdateTag={updateTag}
                  onSaveField={saveContactField}
                />
              ) : (
                <div style={styles.emptyDetail}>Select a contact from the left.</div>
              )}
            </section>
          </main>
        </>
      )}

      {/* ══════════════════════════════════════════════════════════════════════
          VIEW: VVIP INTEL
      ══════════════════════════════════════════════════════════════════════ */}
      {view === VIEWS.VVIP && (
        <div style={{ display: 'grid', gridTemplateColumns: '340px 1fr', gap: 12, height: 'calc(100vh - 120px)' }}>
          {/* Left — search */}
          <div style={{ background: '#fff', border: '1px solid #e8e2d4', borderRadius: 6, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            <div style={{ padding: '14px 16px', borderBottom: '1px solid #e8e2d4' }}>
              <div style={{ fontSize: 10, letterSpacing: 1.5, textTransform: 'uppercase', opacity: 0.55, marginBottom: 8, fontWeight: 600 }}>
                VVIP & Important contacts
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: '#faf8f3', border: '1px solid #e8e2d4', borderRadius: 4, padding: '7px 10px' }}>
                <Search size={14} style={{ opacity: 0.5 }} />
                <input
                  placeholder="Search by name, company, region…"
                  value={vvipSearch}
                  onChange={e => setVvipSearch(e.target.value)}
                  style={{ border: 'none', background: 'transparent', flex: 1, fontSize: 12, fontFamily: 'inherit', color: '#1a1814' }}
                />
              </div>
            </div>
            <div style={{ flex: 1, overflowY: 'auto' }}>
              {/* Show all VVIP/Important if no search */}
              {!vvipSearch.trim() && contacts
                .filter(c => c.tag === 'VVIP' || c.tag === 'Important')
                .map(c => <VvipRow key={c.id} contact={c} selected={selectedVvip?.id === c.id} onClick={() => loadVvipContext(c)} />)
              }
              {/* Show search results */}
              {vvipSearch.trim() && vvipResults.map(c =>
                <VvipRow key={c.id} contact={c} selected={selectedVvip?.id === c.id} onClick={() => loadVvipContext(c)} />
              )}
              {vvipSearch.trim() && vvipResults.length === 0 && (
                <div style={styles.emptyState}>No VVIP/Important contacts found.</div>
              )}
            </div>
          </div>

          {/* Right — contact intelligence */}
          <div style={{ background: '#fff', border: '1px solid #e8e2d4', borderRadius: 6, overflow: 'auto', padding: 24 }}>
            {selectedVvip ? (
              <VvipIntelPanel
                contact={selectedVvip}
                context={vvipContext}
                loading={vvipContextLoading}
                onRefreshContext={() => loadVvipContext(selectedVvip)}
                onSaveField={saveContactField}
              />
            ) : (
              <div style={styles.emptyDetail}>
                <Star size={32} style={{ opacity: 0.2, display: 'block', margin: '0 auto 12px' }} />
                Select a VVIP contact to view intelligence brief
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── Popup ── */}
      {popup && (
        <div style={styles.popupOverlay} onClick={handleDismiss}>
          <div style={styles.popup} onClick={e => e.stopPropagation()}>
            <div style={styles.popupHeader}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <div style={styles.popupPulse} />
                <span style={styles.popupTitle}>New message</span>
                <TagBadge tag={popup.contact.tag} />
                {popup.contact.category == null && <span style={{ fontSize: 10, color: '#8a7cc7' }}>uncategorized</span>}
                {popupQueue.length > 1 && <span style={{ fontSize: 10, opacity: 0.5 }}>+{popupQueue.length - 1} more</span>}
              </div>
              <button onClick={handleDismiss} style={styles.closeBtn}><X size={16} /></button>
            </div>
            <div style={styles.popupSender}>
              <div style={styles.avatar(popup.contact.name || '?', 40)}>
                {(popup.contact.name || '?').charAt(0).toUpperCase()}
              </div>
              <div>
                <div style={{ fontWeight: 600, fontSize: 14 }}>{popup.contact.name}</div>
                <div style={{ fontSize: 11, opacity: 0.6 }}>{popup.contact.number}</div>
              </div>
            </div>
            <div style={styles.popupMsg}>"{popup.message.body}"</div>
            <div style={styles.popupAISection}>
              <div style={styles.aiHeader}>
                <span style={styles.aiTitle}>Suggested reply</span>
                <span style={styles.aiBadge}>Gemini · 2.5 flash</span>
              </div>
              <textarea value={editingSuggestion}
                onChange={e => setEditingSuggestion(e.target.value)}
                style={styles.aiTextarea} />
              <div style={styles.aiActions}>
                <button onClick={regenerate} style={styles.btnSecondary}>
                  <RefreshCw size={13} /> Regenerate
                </button>
                <button onClick={saveDraft} disabled={savingDraft} style={styles.btnSecondary}>
                  <Save size={13} /> {savingDraft ? 'Saving…' : 'Save Draft'}
                </button>
                <button onClick={handleDismiss} style={styles.btnSecondary}>Dismiss</button>
                <button onClick={approveAndSend} style={styles.btnPrimary}>
                  <Send size={13} /> Approve & Send
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Board reply editor (inline in board view) ────────────────────────────────
function BoardReplyEditor({ reply, onSend, onDismiss }) {
  const [text, setText] = useState(reply.draft_reply || reply.suggested_reply || '');
  return (
    <div>
      <textarea value={text} onChange={e => setText(e.target.value)}
        style={{ ...styles.aiTextarea, background: '#f5f1e8', color: '#1a1814', border: '1px solid #d8d2c5', width: '100%', minHeight: 60 }} />
      <div style={{ display: 'flex', gap: 8, marginTop: 8, justifyContent: 'flex-end' }}>
        <button onClick={onDismiss} style={{ ...styles.btnSecondary, color: '#6a6358', border: '1px solid #d8d2c5' }}>
          <X size={12} /> Dismiss
        </button>
        <button onClick={() => onSend(text)} style={styles.btnPrimary}>
          <Send size={12} /> Send
        </button>
      </div>
    </div>
  );
}

// ─── Contact detail panel ─────────────────────────────────────────────────────
function ContactDetail({ contact, threadMsgs, onSetCategory, onUpdateTag, onSaveField }) {
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({
    designation: contact.designation || '',
    company: contact.company || '',
    region: contact.region || '',
    preferred_form: contact.preferred_form || '',
    bio: contact.bio || '',
    notes: contact.notes || '',
  });

  useEffect(() => {
    setForm({
      designation: contact.designation || '',
      company: contact.company || '',
      region: contact.region || '',
      preferred_form: contact.preferred_form || '',
      bio: contact.bio || '',
      notes: contact.notes || '',
    });
  }, [contact.id]);

  const saveAll = async () => {
    for (const [k, v] of Object.entries(form)) {
      if (v !== (contact[k] || '')) await onSaveField(contact.id, k, v);
    }
    setEditing(false);
  };

  return (
    <>
      <div style={styles.contactHeader}>
        <div style={styles.avatar(contact.name || '?', 56)}>
          {(contact.name || '?').charAt(0).toUpperCase()}
        </div>
        <div style={{ flex: 1 }}>
          <div style={styles.contactName}>{contact.name} <TagBadge tag={contact.tag} /></div>
          <div style={styles.contactMeta}>
            {contact.number}
            {contact.company && ` · ${contact.designation || ''} @ ${contact.company}`}
            {contact.region && ` · ${contact.region}`}
          </div>
        </div>
        <button onClick={() => setEditing(!editing)}
          style={{ ...styles.catBtn, fontSize: 11, padding: '6px 12px' }}>
          {editing ? 'Cancel' : 'Edit details'}
        </button>
      </div>

      {/* Edit form */}
      {editing && (
        <div style={{ background: '#faf8f3', border: '1px solid #e8e2d4', borderRadius: 4, padding: 16, marginTop: 12 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 10 }}>
            {[
              ['designation', 'Role / Designation'],
              ['company', 'Company'],
              ['region', 'Region / Location'],
              ['preferred_form', 'Address as (e.g. "Dear Ahmed")'],
            ].map(([k, label]) => (
              <div key={k}>
                <div style={{ fontSize: 10, opacity: 0.55, marginBottom: 4, letterSpacing: 1, textTransform: 'uppercase' }}>{label}</div>
                <input value={form[k]} onChange={e => setForm(f => ({ ...f, [k]: e.target.value }))}
                  style={{ width: '100%', padding: '7px 10px', border: '1px solid #d8d2c5', borderRadius: 4, fontSize: 12, fontFamily: 'inherit', background: '#fff' }} />
              </div>
            ))}
          </div>
          {[['bio', 'Background / Bio'], ['notes', 'Private notes']].map(([k, label]) => (
            <div key={k} style={{ marginBottom: 10 }}>
              <div style={{ fontSize: 10, opacity: 0.55, marginBottom: 4, letterSpacing: 1, textTransform: 'uppercase' }}>{label}</div>
              <textarea value={form[k]} onChange={e => setForm(f => ({ ...f, [k]: e.target.value }))}
                rows={2}
                style={{ width: '100%', padding: '7px 10px', border: '1px solid #d8d2c5', borderRadius: 4, fontSize: 12, fontFamily: 'inherit', background: '#fff', resize: 'vertical' }} />
            </div>
          ))}
          <button onClick={saveAll} style={styles.btnPrimary}><Check size={13} /> Save all changes</button>
        </div>
      )}

      {/* Category */}
      <div style={{ ...styles.categoryBlock, marginTop: 12 }}>
        <div style={styles.categoryLabel}>
          {contact.category == null ? '⚠️ Uncategorized — please pick a category' : 'Category'}
        </div>
        <div style={styles.categoryButtons}>
          <button onClick={() => onSetCategory(contact.id, 'official')}
            style={{ ...styles.catBtn, ...(contact.category === 'official' ? styles.catBtnOfficialActive : {}) }}>
            <Briefcase size={14} /> Official
          </button>
          <button onClick={() => onSetCategory(contact.id, 'personal')}
            style={{ ...styles.catBtn, ...(contact.category === 'personal' ? styles.catBtnPersonalActive : {}) }}>
            <Heart size={14} /> Personal
          </button>
          <button onClick={() => onSetCategory(contact.id, null)} style={styles.catBtnClear} title="Clear">
            <X size={14} />
          </button>
        </div>
        <div style={styles.categoryHint}>
          {contact.category == null && <><AlertCircle size={11} /> Official = AI suggestions. Personal = hidden silently.</>}
          {contact.category === 'official' && <><Check size={11} /> Official — AI reply suggestions active.</>}
          {contact.category === 'personal' && <><BellOff size={11} /> Personal — messages logged silently.</>}
        </div>
      </div>

      {/* Priority */}
      {contact.category === 'official' && (
        <div style={{ ...styles.tagSelector, marginTop: 10 }}>
          <div style={styles.categoryLabel}>Priority tier</div>
          <div style={styles.categoryButtons}>
            {['VVIP', 'Important', 'Normal'].map(t => (
              <button key={t} onClick={() => onUpdateTag(contact.id, t)}
                style={{ ...styles.catBtn, ...(contact.tag === t ? styles.catBtnOfficialActive : {}) }}>
                {t}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Thread */}
      <div style={styles.thread}>
        <div style={styles.threadHeader}>
          Message thread
          {contact.category === 'personal' && <span style={{ marginLeft: 8, fontSize: 10, opacity: 0.5 }}>(personal)</span>}
        </div>
        {threadMsgs.length === 0 ? (
          <div style={{ opacity: 0.5, fontSize: 12, marginTop: 8 }}>No messages yet. Messages appear as they arrive.</div>
        ) : threadMsgs.map(m => (
          <div key={m.id} style={styles.bubble(m.direction === 'incoming' ? 'in' : 'out')}>{m.body}</div>
        ))}
      </div>
    </>
  );
}

// ─── VVIP list row ────────────────────────────────────────────────────────────
function VvipRow({ contact, selected, onClick }) {
  return (
    <div onClick={onClick}
      style={{
        display: 'flex', alignItems: 'center', gap: 10,
        padding: '12px 16px', borderBottom: '1px solid #f0ede6',
        cursor: 'pointer', background: selected ? '#f5f1e8' : 'transparent',
        borderLeft: selected ? '3px solid #d4af37' : '3px solid transparent'
      }}>
      <div style={styles.avatar(contact.name || '?', 36)}>
        {(contact.name || '?').charAt(0).toUpperCase()}
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ fontWeight: 600, fontSize: 13 }}>{contact.name}</span>
          <TagBadge tag={contact.tag} />
        </div>
        <div style={{ fontSize: 11, opacity: 0.5, marginTop: 2 }}>
          {[contact.designation, contact.company, contact.region].filter(Boolean).join(' · ') || contact.number}
        </div>
      </div>
    </div>
  );
}

// ─── VVIP Intelligence Panel ──────────────────────────────────────────────────
function VvipIntelPanel({ contact, context, loading, onRefreshContext, onSaveField }) {
  const [editingNotes, setEditingNotes] = useState(false);
  const [notes, setNotes] = useState(contact.notes || '');

  useEffect(() => setNotes(contact.notes || ''), [contact.id]);

  return (
    <>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, paddingBottom: 18, borderBottom: '1px solid #f0ede6', marginBottom: 20 }}>
        <div style={styles.avatar(contact.name || '?', 56)}>
          {(contact.name || '?').charAt(0).toUpperCase()}
        </div>
        <div style={{ flex: 1 }}>
          <div style={styles.contactName}>{contact.name} <TagBadge tag={contact.tag} /></div>
          <div style={styles.contactMeta}>
            {[contact.designation, contact.company, contact.region].filter(Boolean).join(' · ')}
          </div>
          {contact.preferred_form && (
            <div style={{ fontSize: 11, color: '#6a6358', marginTop: 4, fontStyle: 'italic' }}>
              Address as: "{contact.preferred_form}"
            </div>
          )}
        </div>
        <button onClick={onRefreshContext}
          style={{ ...styles.catBtn, fontSize: 11, padding: '6px 12px' }}>
          <RefreshCw size={12} /> {loading ? 'Generating…' : 'Refresh brief'}
        </button>
      </div>

      {/* AI Intelligence Brief */}
      <div style={{ background: 'linear-gradient(135deg, #1a1814 0%, #2a2620 100%)', borderRadius: 6, padding: 20, marginBottom: 20 }}>
        <div style={{ fontSize: 10, letterSpacing: 1.5, textTransform: 'uppercase', color: '#d4af37', fontWeight: 700, marginBottom: 10 }}>
          AI Intelligence Brief
        </div>
        {loading ? (
          <div style={{ color: 'rgba(250,248,243,0.5)', fontSize: 13, fontStyle: 'italic' }}>Generating brief…</div>
        ) : context ? (
          <div style={{ color: '#faf8f3', fontSize: 13, lineHeight: 1.7 }}>{context}</div>
        ) : (
          <div style={{ color: 'rgba(250,248,243,0.5)', fontSize: 13 }}>
            Click "Refresh brief" to generate an AI intelligence summary for this contact.
          </div>
        )}
      </div>

      {/* Quick stats */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10, marginBottom: 20 }}>
        {[
          { label: 'Last contact', value: contact.last_contact_at ? formatTime(contact.last_contact_at) : 'Never' },
          { label: 'Category', value: contact.category || 'Uncategorized' },
          { label: 'Cadence', value: contact.cadence_days ? `${contact.cadence_days} days` : '7 days' },
        ].map(({ label, value }) => (
          <div key={label} style={{ background: '#faf8f3', border: '1px solid #e8e2d4', borderRadius: 4, padding: '12px 14px' }}>
            <div style={{ fontSize: 9, letterSpacing: 1.2, textTransform: 'uppercase', opacity: 0.55, marginBottom: 4 }}>{label}</div>
            <div style={{ fontWeight: 600, fontSize: 14, fontFamily: "'Fraunces', serif" }}>{value}</div>
          </div>
        ))}
      </div>

      {/* Notes */}
      <div style={{ marginBottom: 20 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
          <div style={styles.categoryLabel}>Private notes</div>
          {!editingNotes ? (
            <button onClick={() => setEditingNotes(true)} style={{ ...styles.catBtn, fontSize: 11, padding: '4px 10px' }}>Edit</button>
          ) : (
            <button onClick={async () => { await onSaveField(contact.id, 'notes', notes); setEditingNotes(false); }}
              style={{ ...styles.btnPrimary, padding: '4px 10px', fontSize: 11 }}>
              <Check size={11} /> Save
            </button>
          )}
        </div>
        {editingNotes ? (
          <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={4}
            style={{ width: '100%', padding: '10px 12px', border: '1px solid #d8d2c5', borderRadius: 4, fontSize: 13, fontFamily: 'inherit', resize: 'vertical' }} />
        ) : (
          <div style={{ background: '#faf8f3', border: '1px solid #e8e2d4', borderRadius: 4, padding: '10px 14px', fontSize: 13, color: '#3a3530', minHeight: 60, lineHeight: 1.6 }}>
            {contact.notes || <span style={{ opacity: 0.4, fontStyle: 'italic' }}>No notes yet. Click Edit to add context about this contact.</span>}
          </div>
        )}
      </div>
    </>
  );
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
function mergeRow(list, payload) {
  if (payload.eventType === 'DELETE') return list.filter(x => x.id !== payload.old.id);
  const row = payload.new;
  const idx = list.findIndex(x => x.id === row.id);
  if (idx === -1) return [...list, row];
  const copy = list.slice();
  copy[idx] = row;
  return copy;
}
