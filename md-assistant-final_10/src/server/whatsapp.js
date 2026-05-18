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
  log.info('Chat sync complete — contacts will appear as messages arrive.');
  io.emit('sync_complete', { count: 0 });
}

// ─── Filter out system/junk numbers ──────────────────────────────────────────
function isJunkNumber(number) {
  if (!number) return true;
  if (number.includes(':')) return true;      // device suffix e.g. 123:15
  if (number.length > 15) return true;        // too long — not a real phone number
  if (number === 'status') return true;
  if (number.startsWith('lid')) return true;
  return false;
}

// ─── Extract readable body from message ──────────────────────────────────────
function extractBody(m) {
  if (!m?.message) return null;
  const msg = m.message;
  const type = Object.keys(msg)[0];

  // Skip these — not real messages
  const skipTypes = ['messageContextInfo', 'protocolMessage', 'reactionMessage', 'senderKeyDistributionMessage', 'deviceSentMessage', 'callLogMesssage', 'encReactionMessage', 'pollUpdateMessage'];
  if (skipTypes.includes(type)) return null;

  // Extract text
  if (type === 'conversation') return msg.conversation || null;
  if (type === 'extendedTextMessage') return msg.extendedTextMessage?.text || null;
  if (type === 'imageMessage') return msg.imageMessage?.caption || '[Image]';
  if (type === 'videoMessage') return msg.videoMessage?.caption || '[Video]';
  if (type === 'audioMessage' || type === 'pttMessage') return '__AUDIO__';
  if (type === 'documentMessage') return `__DOC__:${msg.documentMessage?.fileName || 'document'}`;
  if (type === 'stickerMessage') return '[Sticker]';
  if (type === 'contactMessage') return `[Contact: ${msg.contactMessage?.displayName || ''}]`;
  if (type === 'locationMessage') return '[Location shared]';

  // Unwrap ephemeral/view-once
  if (type === 'ephemeralMessage') return extractBody({ message: msg.ephemeralMessage?.message });
  if (type === 'viewOnceMessage') return extractBody({ message: msg.viewOnceMessage?.message });

  // "Waiting for this message" — encrypted, skip
  if (type === 'encryptedReactionMessage') return null;

  return null; // Skip unknown types silently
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
    retryRequestDelayMs: 2000,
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
        if (!jid) continue;
        if (jid.endsWith('@g.us')) continue;        // skip groups
        if (jid.endsWith('@broadcast')) continue;   // skip broadcast
        if (jid === 'status@broadcast') continue;

        const number = jid.split('@')[0];
        if (isJunkNumber(number)) continue;         // filter 15-digit / device IDs

        const body = extractBody(m);
        if (!body) continue;                        // skip system messages, reactions, etc.

        let mediaBuffer = null;
        let mediaType = null;
        let fileName = null;
        let cleanBody = body;

        if (body === '__AUDIO__') {
          mediaType = 'audio';
          cleanBody = '[Voice message]';
          try { mediaBuffer = await downloadMediaMessage(m, 'buffer', {}); } catch (e) { log.warn('Audio download failed:', e.message); }
        } else if (body.startsWith('__DOC__:')) {
          mediaType = 'document';
          fileName = body.replace('__DOC__:', '');
          cleanBody = '[Document: ' + fileName + ']';
          try { mediaBuffer = await downloadMediaMessage(m, 'buffer', {}); } catch (e) { log.warn('Doc download failed:', e.message); }
        }

        if (m.key.fromMe) {
          if (onOutgoingMessage && mediaType !== 'audio' && mediaType !== 'document') {
            await onOutgoingMessage({ number, body: cleanBody, msgId: m.key.id });
          }
        } else {
          const name = m.pushName || number;
          await onMessage({ number, name, body: cleanBody, msgId: m.key.id, mediaType, mediaBuffer, fileName });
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
