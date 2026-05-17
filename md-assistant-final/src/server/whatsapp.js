import {
  makeWASocket, useMultiFileAuthState,
  DisconnectReason, fetchLatestBaileysVersion
} from '@whiskeysockets/baileys';
import qrcodeTerminal from 'qrcode-terminal';
import QRCode from 'qrcode';
import pino from 'pino';
import path from 'path';

let sock = null;
let currentQR = null;
let currentQRDataUrl = null;
let connectionState = 'disconnected';
let onStatusChangeCallback = null;

export const getQRDataUrl = () => currentQRDataUrl;
export const getConnectionState = () => connectionState;

function setState(state) {
  connectionState = state;
  if (onStatusChangeCallback) onStatusChangeCallback(state);
}

export async function startWhatsApp({ onMessage, onOutgoingMessage, onStatusChange, onSyncReady, log = pino({ level: 'silent' }) }) {
  onStatusChangeCallback = onStatusChange;

  // Auth folder lives in /data on Railway (Volume) or ./auth_info locally
  const authDir = process.env.AUTH_DIR || path.join(process.cwd(), 'auth_info');
  const { state, saveCreds } = await useMultiFileAuthState(authDir);
  const { version } = await fetchLatestBaileysVersion();

  sock = makeWASocket({
    version,
    auth: state,
    logger: pino({ level: 'silent' }),
    printQRInTerminal: false,
    browser: ['MD Assistant', 'Chrome', '1.0']
  });

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      currentQR = qr;
      currentQRDataUrl = await QRCode.toDataURL(qr, { width: 320, margin: 2 });
      console.log('\n────────────────────────────────────────────');
      console.log(' Scan this QR with the MD\'s WhatsApp:');
      console.log(' Or visit your app URL — QR appears in the dashboard.');
      console.log('────────────────────────────────────────────\n');
      qrcodeTerminal.generate(qr, { small: true });
      setState('qr_pending');
    }

    if (connection === 'close') {
      const code = lastDisconnect?.error?.output?.statusCode;
      const shouldReconnect = code !== DisconnectReason.loggedOut;
      log.warn({ code }, 'WhatsApp disconnected');
      setState('disconnected');
      if (shouldReconnect) {
        log.info('Reconnecting in 3s…');
        setTimeout(() => startWhatsApp({ onMessage, onStatusChange, onSyncReady, log }), 3000);
      } else {
        log.error('Logged out — auth cleared, fresh QR coming.');
        // Could auto-clear auth_info here if we want a fresh start
      }
    } else if (connection === 'open') {
      log.info('✅ WhatsApp connected');
      currentQR = null;
      currentQRDataUrl = null;
      setState('connected');
      if (onSyncReady) setTimeout(() => onSyncReady(), 5000);
    }
  });

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return;
    for (const m of messages) {
      try {
        if (!m.message) continue;
        if (m.key.remoteJid?.endsWith('@g.us')) continue; // skip groups
        if (m.key.remoteJid?.endsWith('@broadcast')) continue;

        const number = m.key.remoteJid.split('@')[0];
        const body =
          m.message.conversation ||
          m.message.extendedTextMessage?.text ||
          m.message.imageMessage?.caption ||
          m.message.videoMessage?.caption ||
          '[non-text message]';

        if (m.key.fromMe) {
          // MD sent this from phone directly — capture as outgoing, mark acknowledged
          await onOutgoingMessage({ number, body, msgId: m.key.id });
        } else {
          const name = m.pushName || number;
          await onMessage({ number, name, body, msgId: m.key.id });
        }
      } catch (err) {
        log.error({ err: err.message }, 'Error processing message');
      }
    }
  });

  return sock;
}

export async function sendMessage(number, text) {
  if (!sock) throw new Error('WhatsApp socket not initialised');
  const jid = `${number.replace(/[^0-9]/g, '')}@s.whatsapp.net`;
  await sock.sendMessage(jid, { text });
}

export async function syncAllChats({ supabase, io, log }) {
  log.info('Chat sync — contacts will appear as messages arrive.');
  io.emit('sync_complete', { count: 0 });
}
