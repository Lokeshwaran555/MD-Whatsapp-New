import React from 'react';
import { Smartphone, Wifi } from 'lucide-react';
import { styles } from './ui.jsx';

export default function QRPairing({ status }) {
  return (
    <div style={pageStyles.wrap}>
      <div style={pageStyles.card}>
        <div style={pageStyles.logo}>
          <div style={pageStyles.logoMark}>MD</div>
          <div>
            <div style={pageStyles.logoTitle}>MD Console</div>
            <div style={pageStyles.logoSub}>WhatsApp Personal Assistant</div>
          </div>
        </div>

        <div style={pageStyles.divider} />

        <h2 style={pageStyles.heading}>Pair your WhatsApp</h2>

        {status.qr ? (
          <>
            <div style={pageStyles.qrBox}>
              <img src={status.qr} alt="WhatsApp pairing QR" style={pageStyles.qrImg} />
            </div>
            <div style={pageStyles.steps}>
              <div style={pageStyles.step}>
                <Smartphone size={14} />
                <span>Open <b>WhatsApp</b> on the MD's phone</span>
              </div>
              <div style={pageStyles.step}>
                <span style={pageStyles.stepNumber}>1</span>
                <span>Tap <b>Settings → Linked Devices</b></span>
              </div>
              <div style={pageStyles.step}>
                <span style={pageStyles.stepNumber}>2</span>
                <span>Tap <b>Link a Device</b></span>
              </div>
              <div style={pageStyles.step}>
                <span style={pageStyles.stepNumber}>3</span>
                <span>Point camera at the QR above</span>
              </div>
            </div>
            <div style={pageStyles.note}>
              The QR refreshes every ~20 seconds. After scanning, this page automatically becomes your dashboard.
            </div>
          </>
        ) : (
          <div style={pageStyles.loading}>
            <div style={pageStyles.spinner} />
            <div style={pageStyles.loadingText}>
              {status.whatsapp === 'disconnected'
                ? 'Connecting to WhatsApp servers…'
                : 'Generating QR code…'}
            </div>
          </div>
        )}

        <div style={pageStyles.statusBar}>
          <Wifi size={11} />
          <span>Status: {status.whatsapp}</span>
        </div>
      </div>
    </div>
  );
}

const pageStyles = {
  wrap: {
    minHeight: '100vh',
    background: 'linear-gradient(135deg, #faf8f3 0%, #f0ede6 100%)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
    fontFamily: "'Inter', sans-serif",
  },
  card: {
    width: '100%',
    maxWidth: 460,
    background: '#fff',
    border: '1px solid #e8e2d4',
    borderRadius: 8,
    padding: 32,
    boxShadow: '0 12px 40px rgba(26,24,20,0.08)',
  },
  logo: { display: 'flex', alignItems: 'center', gap: 12, marginBottom: 8 },
  logoMark: {
    width: 42, height: 42, borderRadius: 4,
    background: '#1a1814', color: '#d4af37',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    fontFamily: "'Fraunces', serif", fontWeight: 700, fontSize: 15,
    letterSpacing: 1,
  },
  logoTitle: {
    fontFamily: "'Fraunces', serif", fontSize: 19, fontWeight: 600,
  },
  logoSub: {
    fontSize: 10, letterSpacing: 1.5, textTransform: 'uppercase',
    opacity: 0.5, marginTop: 3,
  },
  divider: {
    height: 1, background: '#e8e2d4', margin: '20px 0',
  },
  heading: {
    fontFamily: "'Fraunces', serif",
    fontSize: 22, fontWeight: 600,
    marginBottom: 16,
  },
  qrBox: {
    background: '#fff', padding: 12,
    border: '1px solid #e8e2d4', borderRadius: 4,
    display: 'flex', justifyContent: 'center',
    marginBottom: 20,
  },
  qrImg: { width: 280, height: 280, display: 'block' },
  steps: { display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 18 },
  step: {
    display: 'flex', alignItems: 'center', gap: 10,
    fontSize: 12.5, color: '#3a3530',
  },
  stepNumber: {
    width: 18, height: 18, borderRadius: '50%',
    background: '#d4af37', color: '#1a1814',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    fontSize: 10, fontWeight: 700,
  },
  note: {
    fontSize: 11, color: '#6a6358', fontStyle: 'italic',
    background: '#faf8f3', padding: '10px 12px', borderRadius: 4,
    lineHeight: 1.5,
  },
  loading: {
    display: 'flex', flexDirection: 'column', alignItems: 'center',
    gap: 14, padding: '40px 20px',
  },
  spinner: {
    width: 36, height: 36, borderRadius: '50%',
    border: '3px solid #e8e2d4', borderTopColor: '#d4af37',
    animation: 'spin 0.9s linear infinite',
  },
  loadingText: { fontSize: 12, color: '#6a6358' },
  statusBar: {
    marginTop: 18, paddingTop: 14,
    borderTop: '1px solid #f0ede6',
    display: 'flex', alignItems: 'center', gap: 5,
    fontSize: 10, opacity: 0.55, letterSpacing: 1, textTransform: 'uppercase',
  },
};
