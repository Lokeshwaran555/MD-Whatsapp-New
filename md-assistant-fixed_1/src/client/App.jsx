import React, { useState, useEffect } from 'react';
import { io } from 'socket.io-client';
import { supabase } from './supabase.js';
import QRPairing from './QRPairing.jsx';
import Dashboard from './Dashboard.jsx';
import { styles, globalCSS } from './ui.jsx';

export default function App() {
  const [status, setStatus] = useState({ whatsapp: 'disconnected', qr: null });
  const [socket, setSocket] = useState(null);

  useEffect(() => {
    // Single-process app: React is served by the same Express server.
    // io() with NO argument connects to the same origin — no VITE_BACKEND_URL needed.
    const s = io();
    setSocket(s);

    s.on('status', (newStatus) => setStatus(newStatus));

    // Also pull current status via REST in case socket emit was missed on connect
    fetch('/api/status')
      .then(r => r.json())
      .then(setStatus)
      .catch(() => {});

    return () => s.disconnect();
  }, []);

  return (
    <>
      <style>{globalCSS}</style>
      {status.whatsapp === 'connected'
        ? <Dashboard socket={socket} />
        : <QRPairing status={status} />
      }
    </>
  );
}
