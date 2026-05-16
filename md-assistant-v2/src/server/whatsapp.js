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
export const getSock = () => sock;

function setState(state) {
  connectionState = state;
  if (onStatusChangeCallback) onStatusChangeCallback(state);
}

// ─── Extract readable text from a Baileys message object ─────────────────────
function extractBody(msg) {
  if (!msg?.message) return '';
  const m = msg.message;
  return (
    m.conversation ||
    m.extendedTextMessage?.text ||
    m.imageMessage?.caption ||
    m.videoMessage?.caption ||
    m.documentMessage?.fileName ||
    m.buttonsResponseMessage?.selectedDisplayText ||
    m.listResponseMessage?.title ||
    '[media]'
  );
}

// ─── Sync all existing WhatsApp chats into Supabase ──────────────────────────
// Called once 5s after first connection, so Baileys has time to load its store.
// Upserts every private chat (skips groups/broadcast) as a contact + conversation.
export async function syncAllChats({ supabase, io, log }) {
  if (!sock) { log.warn('syncAllChats: no socket'); return; }

  try {
    log.info('Chat sync starting…');

    // Baileys keeps a chats map on the socket after connection
    const store = sock.store;
    let chatEntries = [];

    if (store?.chats) {
      // Depending on Baileys version, chats may be a Map or have .all()
      if (typeof store.chats.all === 'function') {
        chatEntries = store.chats.all();
      } else if (store.chats instanceof Map) {
        chatEntries = Array.from(store.chats.values());
      } else if (typeof store.chats === 'object') {
        chatEntries = Object.values(store.chats);
      }
    }

    // Fallback: get chats directly from socket
    if (chatEntries.length === 0 && typeof sock.chats !== 'undefined') {
      chatEntries = Object.values(sock.chats || {});
    }

    if (chatEntries.length === 0) {
      log.warn('Chat store empty — contacts will appear as messages arrive.');
      io.emit('sync_complete', { count: 0 });
      return;
    }

    log.info(`Syncing ${chatEntries.length} chats…`);
    let synced = 0;

    for (const chat of chatEntries) {
      try {
        const jid = chat.id || chat.jid;
        if (!jid) continue;
        if (jid.endsWith('@g.us')) continue;          // skip groups
        if (jid.endsWith('@broadcast')) continue;     // skip broadcast
        if (jid === 'status@broadcast') continue;
        if (!jid.includes('@s.whatsapp.net')) continue;

        const number = jid.split('@')[0];
        const name = chat.name || chat.notify || number;

        const lastMsgAt = chat.conversationTimestamp
          ? new Date(Number(chat.conversationTimestamp) * 1000).toISOString()
          : new Date().toISOString();

        // Get last message preview from the chat's message array
        const msgs = chat.messages?.array || [];
        const lastMsg = msgs[msgs.length - 1];
        const preview = lastMsg ? extractBody(lastMsg) : '';

        // Upsert contact — preserve any fields the user has already set
        const { data: contact, error: ce } = await supabase
          .from('contacts')
          .upsert(
            { number, name, resolved_name: name },
            { onConflict: 'number', ignoreDuplicates: false }
          )
          .select()
          .single();

        if (ce || !contact) { log.warn({ ce }, `Skipping ${number}`); continue; }

        // Upsert conversation
        const { data: existingConv } = await supabase
          .from('conversations')
          .select('id, status')
          .eq('contact_id', contact.id)
          .maybeSingle();

        if (!existingConv) {
          await supabase.from('conversations').insert({
            contact_id: contact.id,
            status: 'pending',
            last_message_at: lastMsgAt,
            last_message_preview: preview,
            unread_count: chat.unreadCount || 0,
          });
        } else {
          // Update timestamp + preview but preserve user-set status
          await supabase.from('conversations')
            .update({ last_message_at: lastMsgAt, last_message_preview: preview })
            .eq('id', existingConv.id);
        }

        synced++;
      } catch (err) {
        log.warn({ err: err.message }, 'Skipped one chat during sync');
      }
    }

    log.info(`✅ Synced ${synced} contacts`);
    io.emit('sync_complete', { count: synced });

  } catch (err) {
    log.error({ err: err.message }, 'syncAllChats crashed');
  }
}

// ─── Main boot ────────────────────────────────────────────────────────────────
export async function startWhatsApp({
  onMessage,
  onStatusChange,
  onSyncReady,
  log = pino({ level: 'silent' })
}) {
  onStatusChangeCallback = onStatusChange;

  const authDir = process.env.AUTH_DIR || path.join(process.cwd(), 'auth_info');
  const { state, saveCreds } = await useMultiFileAuthState(authDir);
  const { version } = await fetchLatestBaileysVersion();

  sock = makeWASocket({
    version,
    auth: state,
    logger: pino({ level: 'silent' }),
    printQRInTerminal: false,
    browser: ['MD Assistant', 'Chrome', '1.0'],
    markOnlineOnConnect: false,
    // Keep a local store so we can read sock.store.chats after connect
    generateHighQualityLinkPreview: false,
  });

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      currentQR = qr;
      currentQRDataUrl = await QRCode.toDataURL(qr, { width: 320, margin: 2 });
      console.log('\n────────────────────────────────────────────');
      console.log(' Scan QR in the dashboard to connect WhatsApp');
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
        log.error('Logged out — delete auth_info/ and restart for fresh QR.');
      }
    } else if (connection === 'open') {
      log.info('✅ WhatsApp connected');
      currentQR = null;
      currentQRDataUrl = null;
      setState('connected');
      // Give Baileys 5s to populate its internal chat store, then sync
      if (onSyncReady) setTimeout(() => onSyncReady(), 5000);
    }
  });

  // ─── Real-time incoming messages ──────────────────────────────────────────
  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return;
    for (const m of messages) {
      try {
        if (!m.message) continue;
        if (m.key.fromMe) continue;
        if (m.key.remoteJid?.endsWith('@g.us')) continue;
        if (m.key.remoteJid?.endsWith('@broadcast')) continue;

        const number = m.key.remoteJid.split('@')[0];
        const name = m.pushName || number;
        const body = extractBody(m);

        await onMessage({ number, name, body, msgId: m.key.id });
      } catch (err) {
        log.error({ err: err.message }, 'Error processing incoming message');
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
