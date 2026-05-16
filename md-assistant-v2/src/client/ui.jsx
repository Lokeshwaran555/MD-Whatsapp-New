import React from 'react';

export const formatTime = (ts) => {
  if (!ts) return '—';
  const diff = Date.now() - new Date(ts).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
};

export const Stat = ({ label, value, accent, muted }) => (
  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end' }}>
    <div style={{
      fontSize: 18, fontWeight: 700,
      color: accent || (muted ? '#8a8580' : '#1a1814'),
      fontFamily: "'Fraunces', Georgia, serif"
    }}>{value}</div>
    <div style={{
      fontSize: 9, letterSpacing: 1.2, textTransform: 'uppercase',
      opacity: muted ? 0.4 : 0.55
    }}>{label}</div>
  </div>
);

export const TagBadge = ({ tag }) => {
  const s = {
    VVIP: { bg: '#1a1814', color: '#d4af37', border: '1px solid #d4af37' },
    Important: { bg: '#fff4e1', color: '#a05a00', border: '1px solid #e8c891' },
    Normal: { bg: '#f0ede6', color: '#6a6358', border: '1px solid #d8d2c5' },
  }[tag] || { bg: '#eee', color: '#666', border: '1px solid #ddd' };
  return (
    <span style={{
      background: s.bg, color: s.color, border: s.border,
      fontSize: 9, padding: '2px 7px', borderRadius: 3, fontWeight: 600,
      letterSpacing: 0.8, textTransform: 'uppercase', marginLeft: 6,
      fontFamily: "'Inter', sans-serif"
    }}>{tag || '—'}</span>
  );
};

export const globalCSS = `
@import url('https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,400;9..144,500;9..144,600;9..144,700&family=JetBrains+Mono:wght@400;500&family=Inter:wght@400;500;600;700&display=swap');
* { box-sizing: border-box; margin: 0; padding: 0; }
body { background: #faf8f3; font-family: 'Inter', sans-serif; }
@keyframes pulse { 0%,100%{transform:scale(1);opacity:1;}50%{transform:scale(1.4);opacity:.5;} }
@keyframes slideUp { from{transform:translateY(20px);opacity:0;}to{transform:translateY(0);opacity:1;} }
@keyframes fadeIn { from{opacity:0;}to{opacity:1;} }
@keyframes spin { to { transform: rotate(360deg); } }
button { font-family: inherit; cursor: pointer; }
button:hover { filter: brightness(0.96); }
textarea { font-family: inherit; resize: vertical; }
textarea:focus, input:focus { outline: 2px solid #1a1814; outline-offset: -2px; }
::-webkit-scrollbar { width: 8px; height: 8px; }
::-webkit-scrollbar-thumb { background: #d8d2c5; border-radius: 4px; }
@media (max-width: 900px) {
  .main-grid { grid-template-columns: 1fr !important; }
}
`;

export const styles = {
  root: { minHeight: '100vh', background: '#faf8f3', color: '#1a1814', padding: 18 },
  header: { display: 'flex', alignItems: 'center', gap: 24, padding: '16px 22px', background: '#fff', border: '1px solid #e8e2d4', borderRadius: 6, marginBottom: 12, flexWrap: 'wrap' },
  logo: { display: 'flex', alignItems: 'center', gap: 12 },
  logoMark: { width: 38, height: 38, borderRadius: 4, background: '#1a1814', color: '#d4af37', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: "'Fraunces', serif", fontWeight: 700, fontSize: 14, letterSpacing: 1 },
  logoTitle: { fontFamily: "'Fraunces', serif", fontSize: 17, fontWeight: 600, lineHeight: 1 },
  logoSub: { fontSize: 10, letterSpacing: 1.5, textTransform: 'uppercase', opacity: 0.5, marginTop: 4 },
  statusPill: { display: 'flex', alignItems: 'center', gap: 6, padding: '6px 12px', background: '#f5f1e8', border: '1px solid #e8e2d4', borderRadius: 20, fontSize: 11, fontWeight: 500 },
  statusDot: { width: 7, height: 7, borderRadius: '50%', background: '#3a9a4a', animation: 'pulse 2s infinite' },
  headerStats: { marginLeft: 'auto', display: 'flex', gap: 26, alignItems: 'center', flexWrap: 'wrap' },
  filterBar: { display: 'flex', alignItems: 'center', gap: 12, padding: '10px 14px', background: '#fff', border: '1px solid #e8e2d4', borderRadius: 6, marginBottom: 12, flexWrap: 'wrap' },
  filterPills: { display: 'flex', gap: 4, flexWrap: 'wrap' },
  filterPill: { padding: '6px 12px', background: 'transparent', border: '1px solid transparent', borderRadius: 4, fontSize: 12, fontWeight: 500, color: '#6a6358' },
  filterPillActive: { background: '#1a1814', color: '#faf8f3', borderColor: '#1a1814' },
  searchBox: { marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 6, padding: '6px 12px', background: '#faf8f3', border: '1px solid #e8e2d4', borderRadius: 4, minWidth: 200 },
  searchInput: { border: 'none', background: 'transparent', flex: 1, fontSize: 12, fontFamily: 'inherit', color: '#1a1814' },
  main: { display: 'grid', gridTemplateColumns: '380px 1fr', gap: 12, height: 'calc(100vh - 180px)' },
  leftPanel: { background: '#fff', border: '1px solid #e8e2d4', borderRadius: 6, display: 'flex', flexDirection: 'column', overflow: 'hidden' },
  panelHeader: { padding: '12px 16px', borderBottom: '1px solid #e8e2d4', fontSize: 10, letterSpacing: 1.5, textTransform: 'uppercase', opacity: 0.55, display: 'flex', alignItems: 'center', gap: 6 },
  convList: { flex: 1, overflowY: 'auto' },
  convRow: { display: 'flex', alignItems: 'flex-start', gap: 10, padding: '12px 14px', borderBottom: '1px solid #f0ede6', cursor: 'pointer' },
  convRowActive: { background: '#f5f1e8', borderLeft: '3px solid #d4af37', paddingLeft: 11 },
  avatar: (name, size = 36) => {
    const colors = ['#8b6f47', '#5a7a8a', '#a06060', '#6a8060', '#7a6080'];
    const idx = name ? name.charCodeAt(0) % colors.length : 0;
    return { width: size, height: size, borderRadius: '50%', background: colors[idx], color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: "'Fraunces', serif", fontWeight: 600, fontSize: size * 0.42, flexShrink: 0 };
  },
  convTop: { display: 'flex', alignItems: 'center', gap: 4 },
  convName: { fontSize: 13, fontWeight: 600, color: '#1a1814', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  convMeta: { display: 'flex', alignItems: 'center', gap: 5, fontSize: 10, opacity: 0.5, marginTop: 4, fontFamily: "'JetBrains Mono', monospace", flexWrap: 'wrap' },
  overdueBadge: { display: 'inline-flex', alignItems: 'center', gap: 3, background: '#fde8e8', color: '#c64545', padding: '1px 5px', borderRadius: 2, opacity: 1, fontSize: 9, fontWeight: 600 },
  uncatBadge: { background: '#ede8f5', color: '#5a4a8a', padding: '1px 5px', borderRadius: 2, opacity: 1, fontSize: 9, fontWeight: 600 },
  unreadDot: { minWidth: 18, height: 18, borderRadius: 9, background: '#1a1814', color: '#d4af37', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, fontWeight: 700, padding: '0 5px' },
  emptyState: { padding: 24, textAlign: 'center', color: '#999', fontSize: 12 },
  rightPanel: { background: '#fff', border: '1px solid #e8e2d4', borderRadius: 6, overflow: 'auto', padding: 22 },
  contactHeader: { display: 'flex', alignItems: 'center', gap: 14, paddingBottom: 18, borderBottom: '1px solid #f0ede6' },
  contactName: { fontFamily: "'Fraunces', serif", fontSize: 22, fontWeight: 600, display: 'flex', alignItems: 'center' },
  contactMeta: { fontSize: 11.5, color: '#6a6358', marginTop: 4, fontFamily: "'JetBrains Mono', monospace" },
  categoryBlock: { marginTop: 18, padding: 16, background: '#faf8f3', border: '1px solid #e8e2d4', borderRadius: 4 },
  tagSelector: { marginTop: 12, padding: 16, background: '#faf8f3', border: '1px solid #e8e2d4', borderRadius: 4 },
  categoryLabel: { fontSize: 10, letterSpacing: 1.5, textTransform: 'uppercase', opacity: 0.55, marginBottom: 10, fontWeight: 600 },
  categoryButtons: { display: 'flex', gap: 8, flexWrap: 'wrap' },
  catBtn: { display: 'flex', alignItems: 'center', gap: 6, padding: '8px 14px', background: '#fff', border: '1px solid #d8d2c5', borderRadius: 4, fontSize: 12, fontWeight: 500, color: '#6a6358' },
  catBtnOfficialActive: { background: '#1a1814', color: '#d4af37', borderColor: '#1a1814', fontWeight: 600 },
  catBtnPersonalActive: { background: '#a06060', color: '#fff', borderColor: '#a06060', fontWeight: 600 },
  catBtnClear: { padding: '8px 10px', background: 'transparent', border: '1px solid #d8d2c5', borderRadius: 4, color: '#999' },
  categoryHint: { fontSize: 11, color: '#6a6358', marginTop: 10, display: 'flex', alignItems: 'center', gap: 5 },
  thread: { marginTop: 22 },
  threadHeader: { fontSize: 10, letterSpacing: 1.5, textTransform: 'uppercase', opacity: 0.55, marginBottom: 10, fontWeight: 600 },
  bubble: (dir) => ({ maxWidth: '75%', padding: '10px 14px', background: dir === 'in' ? '#f5f1e8' : '#1a1814', color: dir === 'in' ? '#1a1814' : '#fff', borderRadius: dir === 'in' ? '12px 12px 12px 2px' : '12px 12px 2px 12px', fontSize: 13, lineHeight: 1.5, marginTop: 6, marginLeft: dir === 'out' ? 'auto' : 0 }),
  aiHeader: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  aiTitle: { fontSize: 11, letterSpacing: 1.5, textTransform: 'uppercase', color: '#d4af37', fontWeight: 700 },
  aiBadge: { fontSize: 9, padding: '2px 7px', background: 'rgba(212, 175, 55, 0.15)', color: '#d4af37', borderRadius: 2, fontFamily: "'JetBrains Mono', monospace" },
  aiTextarea: { width: '100%', minHeight: 70, padding: 12, background: 'rgba(255,255,255,0.05)', color: '#faf8f3', border: '1px solid rgba(212, 175, 55, 0.3)', borderRadius: 4, fontSize: 13, lineHeight: 1.5 },
  aiActions: { display: 'flex', gap: 8, marginTop: 10, justifyContent: 'flex-end', flexWrap: 'wrap' },
  btnSecondary: { display: 'flex', alignItems: 'center', gap: 5, padding: '7px 12px', background: 'transparent', color: '#faf8f3', border: '1px solid rgba(250, 248, 243, 0.25)', borderRadius: 4, fontSize: 11, fontWeight: 500 },
  btnPrimary: { display: 'flex', alignItems: 'center', gap: 5, padding: '7px 14px', background: '#d4af37', color: '#1a1814', border: 'none', borderRadius: 4, fontSize: 11, fontWeight: 700, letterSpacing: 0.5, textTransform: 'uppercase' },
  emptyDetail: { height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#999', fontSize: 13 },
  popupOverlay: { position: 'fixed', inset: 0, background: 'rgba(26, 24, 20, 0.55)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'flex-start', justifyContent: 'flex-end', padding: 30, zIndex: 100, animation: 'fadeIn 0.2s ease-out' },
  popup: { width: 440, background: '#fff', border: '1px solid #e8e2d4', borderRadius: 8, boxShadow: '0 20px 60px rgba(0,0,0,0.25)', overflow: 'hidden', animation: 'slideUp 0.3s ease-out' },
  popupHeader: { padding: '12px 16px', borderBottom: '1px solid #f0ede6', display: 'flex', justifyContent: 'space-between', alignItems: 'center' },
  popupTitle: { fontFamily: "'Fraunces', serif", fontSize: 14, fontWeight: 600 },
  popupPulse: { width: 8, height: 8, borderRadius: '50%', background: '#d4af37', animation: 'pulse 1.4s infinite' },
  closeBtn: { background: 'transparent', border: 'none', color: '#999', padding: 4, display: 'flex' },
  popupSender: { padding: '14px 16px', display: 'flex', alignItems: 'center', gap: 12, background: '#faf8f3' },
  popupMsg: { padding: '16px 20px', fontSize: 14, lineHeight: 1.6, fontStyle: 'italic', color: '#3a3530', borderLeft: '3px solid #d4af37', margin: '0 16px', background: '#fdfbf5' },
  popupAISection: { padding: 16, background: 'linear-gradient(180deg, #1a1814 0%, #2a2620 100%)', color: '#faf8f3' },
};
