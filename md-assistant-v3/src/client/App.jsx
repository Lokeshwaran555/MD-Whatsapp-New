import React, { useState, useEffect } from 'react';
import { io } from 'socket.io-client';
import QRPairing from './QRPairing.jsx';
import Dashboard from './Dashboard.jsx';
import { globalCSS } from './ui.jsx';

export default function App() {
  const [status, setStatus] = useState({ whatsapp: 'disconnected', qr: null });
  const [socket, setSocket] = useState(null);

  useEffect(() => {
    // Single-process: React is served by Express on the same origin.
    // io() with no argument = same-origin connection. No VITE_BACKEND_URL needed.
    const s = io();
    setSocket(s);
    s.on('status', setStatus);
    fetch('/api/status').then(r => r.json()).then(setStatus).catch(() => {});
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
