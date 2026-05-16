import React, { useState, useEffect, useCallback } from 'react';
import {
  Briefcase, Heart, Search, Send, RefreshCw, X,
  Check, AlertCircle, Wifi, BellOff, Users
} from 'lucide-react';
import { supabase } from './supabase.js';
import { styles, TagBadge, Stat, formatTime } from './ui.jsx';

export default function Dashboard({ socket }) {
  const [contacts, setContacts] = useState([]);
  const [conversations, setConversations] = useState([]);
  const [messages, setMessages] = useState([]);          // messages for selected contact only
  const [activeFilter, setActiveFilter] = useState('all');
  const [selectedContactId, setSelectedContactId] = useState(null);
  const [search, setSearch] = useState('');

  // FIX: popup queue — multiple rapid messages don't overwrite each other
  const [popupQueue, setPopupQueue] = useState([]);
  const [editingSuggestion, setEditingSuggestion] = useState('');

  const popup = popupQueue[0] || null;

  const dismissPopup = useCallback(() => {
    setPopupQueue(q => q.slice(1));
  }, []);

  // When the top popup changes, seed the textarea
  useEffect(() => {
    if (popup) setEditingSuggestion(popup.aiReply.suggested_reply);
  }, [popup?.aiReply?.id]);

  // ── Initial data load via Supabase (uses ANON key + RLS) ─────────────────
  useEffect(() => {
    if (!supabase) return;
    (async () => {
      const [{ data: c }, { data: cv }] = await Promise.all([
        supabase.from('contacts').select('*'),
        supabase.from('conversations').select('*')
      ]);
      setContacts(c || []);
      setConversations(cv || []);
      if (c && c.length && !selectedContactId) {
        const firstNonPersonal = c.find(x => x.category !== 'personal');
        if (firstNonPersonal) setSelectedContactId(firstNonPersonal.id);
      }
    })();
  }, []);

  // ── Load messages for selected contact only (not all 500 globally) ────────
  useEffect(() => {
    if (!supabase || !selectedContactId) return;
    setMessages([]);
    supabase
      .from('messages')
      .select('*')
      .eq('contact_id', selectedContactId)
      .order('timestamp', { ascending: false })
      .limit(30)
      .then(({ data }) => setMessages(data || []));
  }, [selectedContactId]);

  // ── Supabase realtime ─────────────────────────────────────────────────────
  useEffect(() => {
    if (!supabase) return;
    const channel = supabase.channel('dashboard')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'contacts' },
        (p) => setContacts(prev => mergeRow(prev, p)))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'conversations' },
        (p) => setConversations(prev => mergeRow(prev, p)))
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' },
        (p) => {
          // Only add to thread if it's for the currently selected contact
          if (p.new.contact_id === selectedContactId) {
            setMessages(prev => [p.new, ...prev]);
          }
        })
      .subscribe();
    return () => supabase.removeChannel(channel);
  }, [selectedContactId]);

  // ── Socket.IO popup events ────────────────────────────────────────────────
  useEffect(() => {
    if (!socket) return;
    const handler = ({ contact, message, aiReply }) => {
      if (contact.category === 'personal') return;
      // FIX: push to queue instead of replacing — concurrent messages won't be lost
      setPopupQueue(q => [...q, { contact, message, aiReply }]);
      if (['VVIP', 'Important'].includes(contact.tag) && Notification.permission === 'granted') {
        new Notification(`Message from ${contact.name}`, { body: message.body });
      }
    };
    socket.on('new_message', handler);
    return () => socket.off('new_message', handler);
  }, [socket]);

  // ── Request notification permission ──────────────────────────────────────
  useEffect(() => {
    if ('Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission();
    }
  }, []);

  // ── Derived state ─────────────────────────────────────────────────────────
  const visibleConversations = conversations
    .map((c) => ({ ...c, contact: contacts.find((x) => x.id === c.contact_id) }))
    .filter((c) => c.contact && c.contact.category !== 'personal')
    .filter((c) => {
      if (activeFilter === 'all') return true;
      if (activeFilter === 'vvip') return c.contact.tag === 'VVIP';
      if (activeFilter === 'important') return c.contact.tag === 'Important';
      if (activeFilter === 'pending') return c.status === 'pending';
      if (activeFilter === 'done') return c.status === 'done';
      if (activeFilter === 'uncategorized') return c.contact.category == null;
      return true;
    })
    .filter((c) => {
      if (!search) return true;
      const q = search.toLowerCase();
      return (c.contact.name || '').toLowerCase().includes(q) ||
             (c.contact.number || '').includes(q);
    })
    .sort((a, b) => new Date(b.last_message_at || 0) - new Date(a.last_message_at || 0));

  const stats = {
    pending: visibleConversations.filter((c) => c.status === 'pending').length,
    vvip: contacts.filter((c) => c.category !== 'personal' && c.tag === 'VVIP').length,
    overdue: visibleConversations.filter((c) => c.overdue).length,
    uncategorized: contacts.filter((c) => c.category == null).length,
    personal: contacts.filter((c) => c.category === 'personal').length,
  };

  const selectedContact = contacts.find((c) => c.id === selectedContactId);
  const threadMsgs = [...messages].reverse(); // oldest first for display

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

  // FIX: dismiss now calls the server so status is saved as 'dismissed' in DB
  const handleDismiss = async () => {
    if (!popup) return;
    await fetch(`/api/replies/${popup.aiReply.id}/dismiss`, { method: 'POST' }).catch(() => {});
    dismissPopup();
  };

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <div style={styles.root}>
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
        <div style={styles.headerStats}>
          <Stat label="Pending" value={stats.pending} />
          <Stat label="VVIP" value={stats.vvip} accent="#d4af37" />
          <Stat label="Overdue" value={stats.overdue} accent="#c64545" />
          <Stat label="Uncategorized" value={stats.uncategorized} accent="#8a7cc7" />
          <Stat label="Personal (hidden)" value={stats.personal} muted />
        </div>
      </header>

      <div style={styles.filterBar}>
        <div style={styles.filterPills}>
          {[
            { id: 'all', label: 'All Official' },
            { id: 'vvip', label: 'VVIP' },
            { id: 'important', label: 'Important' },
            { id: 'pending', label: 'Pending' },
            { id: 'done', label: 'Done' },
            { id: 'uncategorized', label: `Uncategorized (${stats.uncategorized})` },
          ].map((f) => (
            <button key={f.id} onClick={() => setActiveFilter(f.id)}
              style={{ ...styles.filterPill, ...(activeFilter === f.id ? styles.filterPillActive : {}) }}>
              {f.label}
            </button>
          ))}
        </div>
        <div style={styles.searchBox}>
          <Search size={14} style={{ opacity: 0.5 }} />
          <input placeholder="Search by name or number…"
            value={search} onChange={(e) => setSearch(e.target.value)}
            style={styles.searchInput} />
        </div>
      </div>

      <main style={styles.main}>
        <aside style={styles.leftPanel}>
          <div style={styles.panelHeader}>
            <Users size={14} /> <span>Conversations · {visibleConversations.length}</span>
          </div>
          <div style={styles.convList}>
            {visibleConversations.length === 0 && (
              <div style={styles.emptyState}>
                {contacts.length === 0
                  ? 'Waiting for your first message…'
                  : 'No conversations match this filter.'}
              </div>
            )}
            {visibleConversations.map((c) => {
              const isActive = c.contact.id === selectedContactId;
              return (
                <div key={c.contact.id} onClick={() => setSelectedContactId(c.contact.id)}
                  style={{ ...styles.convRow, ...(isActive ? styles.convRowActive : {}) }}>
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
                      {c.overdue && <span style={styles.overdueBadge}><AlertCircle size={10} /> overdue</span>}
                      {c.contact.category == null && <span style={styles.uncatBadge}>uncategorized</span>}
                    </div>
                  </div>
                  {c.unread_count > 0 && <div style={styles.unreadDot}>{c.unread_count}</div>}
                </div>
              );
            })}
          </div>
        </aside>

        <section style={styles.rightPanel}>
          {selectedContact && selectedContact.category !== 'personal' ? (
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

              <div style={styles.categoryBlock}>
                <div style={styles.categoryLabel}>Category</div>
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
                  {selectedContact.category == null && (<><AlertCircle size={11} /> Pick Official or Personal.</>)}
                  {selectedContact.category === 'official' && (<><Check size={11} /> Official — AI suggestions active.</>)}
                  {selectedContact.category === 'personal' && (<><BellOff size={11} /> Personal — hidden.</>)}
                </div>
              </div>

              <div style={styles.tagSelector}>
                <div style={styles.categoryLabel}>Priority</div>
                <div style={styles.categoryButtons}>
                  {['VVIP', 'Important', 'Normal'].map(t => (
                    <button key={t} onClick={() => updateTag(selectedContact.id, t)}
                      style={{
                        ...styles.catBtn,
                        ...(selectedContact.tag === t ? styles.catBtnOfficialActive : {})
                      }}>
                      {t}
                    </button>
                  ))}
                </div>
              </div>

              <div style={styles.thread}>
                <div style={styles.threadHeader}>Recent messages</div>
                {threadMsgs.length === 0 && (
                  <div style={{ opacity: 0.5, fontSize: 12 }}>No messages yet.</div>
                )}
                {threadMsgs.map((m) => (
                  <div key={m.id} style={styles.bubble(m.direction === 'incoming' ? 'in' : 'out')}>
                    {m.body}
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div style={styles.emptyDetail}>Select an official conversation from the left.</div>
          )}
        </section>
      </main>

      {/* Popup — shows one at a time from the queue */}
      {popup && (
        <div style={styles.popupOverlay} onClick={handleDismiss}>
          <div style={styles.popup} onClick={(e) => e.stopPropagation()}>
            <div style={styles.popupHeader}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <div style={styles.popupPulse} />
                <span style={styles.popupTitle}>New message</span>
                <TagBadge tag={popup.contact.tag} />
                {/* Show queue depth if more messages are waiting */}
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
                onChange={(e) => setEditingSuggestion(e.target.value)}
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

// Merge a Supabase realtime payload into a list
function mergeRow(list, payload) {
  if (payload.eventType === 'DELETE') return list.filter((x) => x.id !== payload.old.id);
  const row = payload.new;
  const idx = list.findIndex((x) => x.id === row.id);
  if (idx === -1) return [...list, row];
  const copy = list.slice();
  copy[idx] = row;
  return copy;
}
