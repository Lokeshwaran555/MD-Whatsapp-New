import {
  makeWASocket, useMultiFileAuthState,
  DisconnectReason, fetchLatestBaileysVersion,
  downloadMediaMessage
} from '@whiskeysockets/baileys';
import qrcodeTerminal from 'qrcode-terminal';
import QRCode from 'qrcode';
import pino from 'pino';
import path from 'path';
import fs from 'fs';

let sock = null;
let currentQRDataUrl = null;
let connectionState = 'disconnected';
let onStatusChangeCb = null;

export const getQRDataUrl = () => currentQRDataUrl;
export const getConnectionState = () => connectionState;

function setState(s) { connectionState = s; if (onStatusChangeCb) onStatusChangeCb(s); }

export async function syncAllChats({ supabase, io, log }) {
  log.info('Chat sync — contacts will appear as messages arrive.');
  io.emit('sync_complete', { count: 0 });
}

export async function startWhatsApp({ onMessage, onOutgoingMessage, onStatusChange, onSyncReady, log = pino({ level: 'silent' }) }) {
  onStatusChangeCb = onStatusChange;
  const authDir = process.env.AUTH_DIR || path.join(process.cwd(), 'auth_info');
  if (!fs.existsSync(authDir)) fs.mkdirSync(authDir, { recursive: true });

  const { state, saveCreds } = await useMultiFileAuthState(authDir);
  const { version } = await fetchLatestBaileysVersion();

  sock = makeWASocket({
    version, auth: state,
    logger: pino({ level: 'silent' }),
    printQRInTerminal: false,
    browser: ['MD Assistant', 'Chrome', '1.0'],
    markOnlineOnConnect: false,
  });

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect, qr } = update;
    if (qr) {
      currentQRDataUrl = await QRCode.toDataURL(qr, { width: 320, margin: 2 });
      qrcodeTerminal.generate(qr, { small: true });
      setState('qr_pending');
    }
    if (connection === 'close') {
      const code = lastDisconnect?.error?.output?.statusCode;
      setState('disconnected');
      if (code !== DisconnectReason.loggedOut) {
        log.info('Reconnecting in 3s…');
        setTimeout(() => startWhatsApp({ onMessage, onOutgoingMessage, onStatusChange, onSyncReady, log }), 3000);
      } else {
        log.error('Logged out — delete auth_info/ and restart.');
      }
    } else if (connection === 'open') {
      log.info('✅ WhatsApp connected');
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
        const jid = m.key.remoteJid;
        if (jid?.endsWith('@g.us')) continue;
        if (jid?.endsWith('@broadcast')) continue;

        const number = jid?.split('@')[0] || '';
        // Skip device suffix numbers (e.g. 1234567890:15)
        if (number.includes(':')) continue;

        // Determine message type and extract content
        const msgType = Object.keys(m.message)[0];
        let body = '';
        let mediaType = null;
        let mediaBuffer = null;

        if (msgType === 'conversation') {
          body = m.message.conversation;
        } else if (msgType === 'extendedTextMessage') {
          body = m.message.extendedTextMessage?.text || '';
        } else if (msgType === 'imageMessage') {
          body = m.message.imageMessage?.caption || '[Image]';
          mediaType = 'image';
        } else if (msgType === 'videoMessage') {
          body = m.message.videoMessage?.caption || '[Video]';
          mediaType = 'video';
        } else if (msgType === 'audioMessage' || msgType === 'pttMessage') {
          body = '[Voice message]';
          mediaType = 'audio';
          try {
            mediaBuffer = await downloadMediaMessage(m, 'buffer', {});
          } catch (e) { log.warn('Could not download audio:', e.message); }
        } else if (msgType === 'documentMessage') {
          const doc = m.message.documentMessage;
          body = `[Document: ${doc?.fileName || 'file'}]`;
          mediaType = 'document';
          try {
            mediaBuffer = await downloadMediaMessage(m, 'buffer', {});
          } catch (e) { log.warn('Could not download doc:', e.message); }
        } else {
          body = `[${msgType}]`;
        }

        if (!body && !mediaBuffer) continue;

        if (m.key.fromMe) {
          if (onOutgoingMessage) {
            await onOutgoingMessage({ number, body: body || '[sent]', msgId: m.key.id });
          }
        } else {
          const name = m.pushName || number;
          await onMessage({ number, name, body, msgId: m.key.id, mediaType, mediaBuffer });
        }
      } catch (err) {
        log.error({ err: err.message }, 'Error processing message');
      }
    }
  });

  return sock;
}

export async function sendMessage(number, text) {
  if (!sock) throw new Error('WhatsApp not connected');
  const jid = `${number.replace(/[^0-9]/g, '')}@s.whatsapp.net`;
  await sock.sendMessage(jid, { text });
}
