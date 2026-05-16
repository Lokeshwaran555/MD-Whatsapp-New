import React, { useState, useEffect, useCallback } from 'react';
import {
  Briefcase, Heart, Search, Send, RefreshCw, X,
  Check, AlertCircle, Wifi, BellOff, Users, RotateCw
} from 'lucide-react';
import { supabase } from './supabase.js';
import { styles, TagBadge, Stat, formatTime } from './ui.jsx';

export default function Dashboard({ socket }) {
  const [contacts, setContacts] = useState([]);
  const [conversations, setConversations] = useState([]);
  const [messages, setMessages] = useState([]);
  const [activeFilter, setActiveFilter] = useState('all');
  const [selectedContactId, setSelectedContactId] = useState(null);
  const [search, setSearch] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [syncCount, setSyncCount] = useState(null);

  // Popup queue — multiple messages won't overwrite each other
  const [popupQueue, setPopupQueue] = useState([]);
  const [editingSuggestion, setEditingSuggestion] = useState('');
  const popup = popupQueue[0] || null;

  const dismissPopup = useCallback(() => {
    setPopupQueue(q => q.slice(1));
  }, []);

  useEffect(() => {
    if (popup) setEditingSuggestion(popup.aiReply.suggested_reply);
  }, [popup?.aiReply?.id]);

  // ── Initial load — ALL contacts + conversations ───────────────────────────
  useEffect(() => {
    if (!supabase) return;
    (async () => {
      const [{ data: c }, { data: cv }] = await Promise.all([
        supabase.from('contacts').select('*').order('updated_at', { ascending: false }),
        supabase.from('conversations').select('*').order('last_message_at', { ascending: false })
      ]);
      setContacts(c || []);
      setConversations(cv || []);
      // Auto-select first non-personal contact
      if (c?.length && !selectedContactId) {
        const first = c.find(x => x.category !== 'personal') || c[0];
        if (first) setSelectedContactId(first.id);
      }
    })();
  }, []);

  // ── Load messages for selected contact ───────────────────────────────────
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

  // ── Supabase realtime ─────────────────────────────────────────────────────
  useEffect(() => {
    if (!supabase) return;
    const channel = supabase.channel('dashboard')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'contacts' },
        p => setContacts(prev => mergeRow(prev, p)))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'conversations' },
        p => setConversations(prev => mergeRow(prev, p)))
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' },
        p => {
          if (p.new.contact_id === selectedContactId) {
            setMessages(prev => [p.new, ...prev]);
          }
        })
      .subscribe();
    return () => supabase.removeChannel(channel);
  }, [selectedContactId]);

  // ── Socket.IO events ──────────────────────────────────────────────────────
  useEffect(() => {
    if (!socket) return;

    // New incoming message — add to popup queue (all non-personal contacts)
    const onNewMessage = ({ contact, conversation, message, aiReply }) => {
      if (contact.category === 'personal') return;
      setPopupQueue(q => [...q, { contact, conversation, message, aiReply }]);
      // Browser notification for VVIP/Important
      if (['VVIP', 'Important'].includes(contact.tag) && Notification.permission === 'granted') {
        new Notification(`Message from ${contact.name}`, { body: message.body });
      }
    };

    // Sync complete — refresh contacts list
    const onSyncComplete = ({ count }) => {
      setSyncing(false);
      setSyncCount(count);
      // Reload contacts after sync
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

    const onContactCreated = (contact) => {
      setContacts(prev => {
        if (prev.find(c => c.id === contact.id)) return prev;
        return [contact, ...prev];
      });
    };

    socket.on('new_message', onNewMessage);
    socket.on('sync_complete', onSyncComplete);
    socket.on('contact_created', onContactCreated);
    socket.on('conversation_updated', (conv) => {
      setConversations(prev => mergeRow(prev, { eventType: 'UPDATE', new: conv }));
    });

    return () => {
      socket.off('new_message', onNewMessage);
      socket.off('sync_complete', onSyncComplete);
      socket.off('contact_created', onContactCreated);
      socket.off('conversation_updated');
    };
  }, [socket]);

  // ── Browser notification permission ──────────────────────────────────────
  useEffect(() => {
    if ('Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission();
    }
  }, []);

  // ── Manual sync ───────────────────────────────────────────────────────────
  const triggerSync = async () => {
    setSyncing(true);
    setSyncCount(null);
    await fetch('/api/sync', { method: 'POST' }).catch(() => setSyncing(false));
  };

  // ── Derived state ─────────────────────────────────────────────────────────
  // Build list: every contact that has a conversation, sorted by last message
  const allRows = conversations
    .map(c => ({ ...c, contact: contacts.find(x => x.id === c.contact_id) }))
    .filter(c => c.contact) // must have a contact record
    .filter(c => {
      // Filter tab
      if (activeFilter === 'official') return c.contact.category === 'official';
      if (activeFilter === 'personal') return c.contact.category === 'personal';
      if (activeFilter === 'uncategorized') return c.contact.category == null;
      if (activeFilter === 'vvip') return c.contact.tag === 'VVIP';
      if (activeFilter === 'important') return c.contact.tag === 'Important';
      if (activeFilter === 'pending') return c.status === 'pending' && c.contact.category !== 'personal';
      if (activeFilter === 'done') return c.status === 'done';
      return true; // 'all'
    })
    .filter(c => {
      if (!search) return true;
      const q = search.toLowerCase();
      return (c.contact.name || '').toLowerCase().includes(q) ||
             (c.contact.number || '').includes(q);
    })
    .sort((a, b) => new Date(b.last_message_at || 0) - new Date(a.last_message_at || 0));

  const stats = {
    all: conversations.length,
    pending: conversations.filter(c => {
      const ct = contacts.find(x => x.id === c.contact_id);
      return c.status === 'pending' && ct?.category !== 'personal';
    }).length,
    uncategorized: contacts.filter(c => c.category == null).length,
    vvip: contacts.filter(c => c.tag === 'VVIP' && c.category !== 'personal').length,
    personal: contacts.filter(c => c.category === 'personal').length,
    official: contacts.filter(c => c.category === 'official').length,
  };

  const selectedContact = contacts.find(c => c.id === selectedContactId);
  const threadMsgs = [...messages].reverse();

  // ── Actions ───────────────────────────────────────────────────────────────
  const setCategory = async (contactId, category) => {
    await fetch(`/api/contacts/${contactId}/category`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category })
    });
  };

  const updateTag = async (contactId, tag) => {
    await fetch(`/api/contacts/${contactId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tag })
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
  };

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <div style={styles.root}>
      {/* Header */}
      <header style={styles.header}>
        <div style={styles.logo}>
          <div style={styles.logoMark}>MD</div>
          <div>
            <div style={styles.logoTitle}>MD Console</div>
            <div style={styles.logoSub}>WhatsApp Personal Assistant</div>
          </div>
        </div>
        <div style={styles.statusPill}>
          <span style={{ ...styles.statusDot, background: '#3a9a4a' }} />
          <Wifi size={13} />
          <span>Connected · MD line</span>
        </div>

        {/* Sync button */}
        <button onClick={triggerSync} disabled={syncing}
          style={{ ...styles.catBtn, marginLeft: 8, fontSize: 11, padding: '6px 12px' }}
          title="Re-sync all WhatsApp contacts">
          <RotateCw size={13} style={{ animation: syncing ? 'spin 1s linear infinite' : 'none' }} />
          {syncing ? 'Syncing…' : syncCount != null ? `Synced ${syncCount}` : 'Sync Contacts'}
        </button>

        <div style={styles.headerStats}>
          <Stat label="All Chats" value={stats.all} />
          <Stat label="Pending" value={stats.pending} />
          <Stat label="Official" value={stats.official} accent="#3a7a4a" />
          <Stat label="Uncategorized" value={stats.uncategorized} accent="#8a7cc7" />
          <Stat label="Personal" value={stats.personal} muted />
          <Stat label="VVIP" value={stats.vvip} accent="#d4af37" />
        </div>
      </header>

      {/* Filter bar */}
      <div style={styles.filterBar}>
        <div style={styles.filterPills}>
          {[
            { id: 'all', label: `All (${stats.all})` },
            { id: 'uncategorized', label: `Uncategorized (${stats.uncategorized})` },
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
          <input placeholder="Search name or number…"
            value={search} onChange={e => setSearch(e.target.value)}
            style={styles.searchInput} />
        </div>
      </div>

      <main style={styles.main}>
        {/* Left panel — all contacts */}
        <aside style={styles.leftPanel}>
          <div style={styles.panelHeader}>
            <Users size={14} />
            <span>Contacts · {allRows.length}</span>
          </div>
          <div style={styles.convList}>
            {allRows.length === 0 && (
              <div style={styles.emptyState}>
                {contacts.length === 0
                  ? 'No contacts yet. Sync or wait for a message.'
                  : 'No contacts match this filter.'}
              </div>
            )}
            {allRows.map(c => {
              const isActive = c.contact.id === selectedContactId;
              const isPersonal = c.contact.category === 'personal';
              const isUncategorized = c.contact.category == null;
              return (
                <div key={c.contact.id}
                  onClick={() => setSelectedContactId(c.contact.id)}
                  style={{
                    ...styles.convRow,
                    ...(isActive ? styles.convRowActive : {}),
                    opacity: isPersonal ? 0.5 : 1,
                  }}>
                  <div style={styles.avatar(c.contact.name || '?')}>
                    {(c.contact.name || '?').charAt(0).toUpperCase()}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={styles.convTop}>
                      <span style={styles.convName}>{c.contact.name || c.contact.number}</span>
                      <TagBadge tag={c.contact.tag} />
                    </div>
                    <div style={styles.convMeta}>
                      <span>{c.contact.number}</span>
                      <span>·</span>
                      <span>{formatTime(c.last_message_at)}</span>
                      {c.overdue && (
                        <span style={styles.overdueBadge}><AlertCircle size={10} /> overdue</span>
                      )}
                    </div>
                    {/* Last message preview */}
                    {c.last_message_preview && (
                      <div style={{
                        fontSize: 11, color: '#6a6358', marginTop: 2,
                        overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                        maxWidth: 260
                      }}>
                        {c.last_message_preview}
                      </div>
                    )}
                    {/* Category badges */}
                    <div style={{ display: 'flex', gap: 4, marginTop: 3, flexWrap: 'wrap' }}>
                      {isUncategorized && (
                        <span style={styles.uncatBadge}>needs categorizing</span>
                      )}
                      {isPersonal && (
                        <span style={{ ...styles.uncatBadge, background: '#fde8e8', color: '#a06060' }}>personal</span>
                      )}
                      {c.contact.category === 'official' && (
                        <span style={{ ...styles.uncatBadge, background: '#e8f5e8', color: '#3a6a3a' }}>official</span>
                      )}
                      {c.status === 'pending' && c.contact.category !== 'personal' && (
                        <span style={{ ...styles.uncatBadge, background: '#fff4e1', color: '#a05a00' }}>pending reply</span>
                      )}
                    </div>
                  </div>
                  {c.unread_count > 0 && (
                    <div style={styles.unreadDot}>{c.unread_count}</div>
                  )}
                </div>
              );
            })}
          </div>
        </aside>

        {/* Right panel — contact detail + thread */}
        <section style={styles.rightPanel}>
          {selectedContact ? (
            <>
              <div style={styles.contactHeader}>
                <div style={styles.avatar(selectedContact.name || '?', 56)}>
                  {(selectedContact.name || '?').charAt(0).toUpperCase()}
                </div>
                <div style={{ flex: 1 }}>
                  <div style={styles.contactName}>
                    {selectedContact.name} <TagBadge tag={selectedContact.tag} />
                  </div>
                  <div style={styles.contactMeta}>
                    {selectedContact.number}
                    {selectedContact.company && ` · ${selectedContact.designation || ''} @ ${selectedContact.company}`}
                  </div>
                </div>
              </div>

              {/* Category picker — shown for ALL contacts */}
              <div style={styles.categoryBlock}>
                <div style={styles.categoryLabel}>
                  {selectedContact.category == null
                    ? '⚠️  Uncategorized — please pick a category'
                    : 'Category'}
                </div>
                <div style={styles.categoryButtons}>
                  <button onClick={() => setCategory(selectedContact.id, 'official')}
                    style={{ ...styles.catBtn, ...(selectedContact.category === 'official' ? styles.catBtnOfficialActive : {}) }}>
                    <Briefcase size={14} /> Official
                  </button>
                  <button onClick={() => setCategory(selectedContact.id, 'personal')}
                    style={{ ...styles.catBtn, ...(selectedContact.category === 'personal' ? styles.catBtnPersonalActive : {}) }}>
                    <Heart size={14} /> Personal
                  </button>
                  <button onClick={() => setCategory(selectedContact.id, null)}
                    style={styles.catBtnClear} title="Clear category">
                    <X size={14} />
                  </button>
                </div>
                <div style={styles.categoryHint}>
                  {selectedContact.category == null && <><AlertCircle size={11} /> Pick a category. Official contacts get AI suggestions. Personal contacts are hidden.</>}
                  {selectedContact.category === 'official' && <><Check size={11} /> Official — AI reply suggestions active.</>}
                  {selectedContact.category === 'personal' && <><BellOff size={11} /> Personal — messages logged silently, no AI, hidden from main view.</>}
                </div>
              </div>

              {/* Priority — only for official */}
              {selectedContact.category === 'official' && (
                <div style={styles.tagSelector}>
                  <div style={styles.categoryLabel}>Priority</div>
                  <div style={styles.categoryButtons}>
                    {['VVIP', 'Important', 'Normal'].map(t => (
                      <button key={t} onClick={() => updateTag(selectedContact.id, t)}
                        style={{ ...styles.catBtn, ...(selectedContact.tag === t ? styles.catBtnOfficialActive : {}) }}>
                        {t}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Message thread */}
              <div style={styles.thread}>
                <div style={styles.threadHeader}>
                  Message thread
                  {selectedContact.category === 'personal' && (
                    <span style={{ marginLeft: 8, fontSize: 10, opacity: 0.5 }}>(personal — hidden from AI)</span>
                  )}
                </div>
                {threadMsgs.length === 0 ? (
                  <div style={{ opacity: 0.5, fontSize: 12, marginTop: 8 }}>
                    No messages recorded yet. Messages will appear here as they arrive.
                  </div>
                ) : (
                  threadMsgs.map(m => (
                    <div key={m.id} style={styles.bubble(m.direction === 'incoming' ? 'in' : 'out')}>
                      {m.body}
                    </div>
                  ))
                )}
              </div>
            </>
          ) : (
            <div style={styles.emptyDetail}>Select a contact from the left to view details.</div>
          )}
        </section>
      </main>

      {/* Popup — one at a time from queue */}
      {popup && (
        <div style={styles.popupOverlay} onClick={handleDismiss}>
          <div style={styles.popup} onClick={e => e.stopPropagation()}>
            <div style={styles.popupHeader}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <div style={styles.popupPulse} />
                <span style={styles.popupTitle}>New message</span>
                <TagBadge tag={popup.contact.tag} />
                {popup.contact.category == null && (
                  <span style={{ fontSize: 10, color: '#8a7cc7', marginLeft: 4 }}>uncategorized</span>
                )}
                {popupQueue.length > 1 && (
                  <span style={{ fontSize: 10, opacity: 0.5, marginLeft: 4 }}>
                    +{popupQueue.length - 1} more
                  </span>
                )}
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

function mergeRow(list, payload) {
  if (payload.eventType === 'DELETE') return list.filter(x => x.id !== payload.old.id);
  const row = payload.new;
  const idx = list.findIndex(x => x.id === row.id);
  if (idx === -1) return [...list, row];
  const copy = list.slice();
  copy[idx] = row;
  return copy;
}
