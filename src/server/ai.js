const OPENROUTER_KEY = process.env.OPENROUTER_KEY;
const APIFY_TOKEN = process.env.APIFY_TOKEN;

export const AVAILABLE_MODELS = [
  { id: 'google/gemini-2.0-flash-001',          label: 'Gemini 2.0 Flash',      tier: 'free', note: 'Best free — fast & smart' },
  { id: 'deepseek/deepseek-r1:free',            label: 'DeepSeek R1',            tier: 'free', note: 'Strong reasoning' },
  { id: 'deepseek/deepseek-v3:free',            label: 'DeepSeek V3',            tier: 'free', note: 'Fast & capable' },
  { id: 'microsoft/phi-4-reasoning:free',       label: 'Phi-4 Reasoning',        tier: 'free', note: 'Good for business replies' },
  { id: 'openrouter/auto',                      label: 'Auto (best available)',  tier: 'free', note: 'OpenRouter picks best' },
  { id: 'anthropic/claude-sonnet-4-5',          label: 'Claude Sonnet 4.5',      tier: 'paid', note: '~$0.003/reply' },
  { id: 'anthropic/claude-haiku-4-5',           label: 'Claude Haiku 4.5',       tier: 'paid', note: '~$0.001/reply — fast' },
  { id: 'openai/gpt-4o',                        label: 'GPT-4o',                 tier: 'paid', note: '~$0.005/reply' },
  { id: 'openai/gpt-4o-mini',                   label: 'GPT-4o Mini',            tier: 'paid', note: '~$0.0002/reply' },
  { id: 'google/gemini-2.5-flash',              label: 'Gemini 2.5 Flash',       tier: 'paid', note: '~$0.001/reply' },
];

let activeModel = process.env.AI_MODEL || 'google/gemini-2.0-flash-001';
export function setActiveModel(id) { if (AVAILABLE_MODELS.find(m => m.id === id)) { activeModel = id; return true; } return false; }
export function getActiveModel() { return activeModel; }

async function callAI(system, user, maxTokens = 300, model = null) {
  if (!OPENROUTER_KEY) return null;
  try {
    const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${OPENROUTER_KEY}`, 'Content-Type': 'application/json', 'HTTP-Referer': 'https://md-console.app', 'X-Title': 'MD Console' },
      body: JSON.stringify({ model: model || activeModel, max_tokens: maxTokens, temperature: 0.55, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] })
    });
    if (!res.ok) { console.error(`OpenRouter ${res.status}:`, (await res.text()).slice(0, 200)); return null; }
    const json = await res.json();
    return json?.choices?.[0]?.message?.content?.trim() || null;
  } catch (err) { console.error('AI:', err.message); return null; }
}

// ─── Language detection & translation ────────────────────────────────────────
export async function detectAndTranslate(message) {
  if (!OPENROUTER_KEY) return { originalLanguage: 'English', englishText: message, isMultilingual: false };

  const system = `You are a language detector and translator. Analyze the given message and respond with ONLY a JSON object in this exact format:
{"language": "detected language name", "isEnglish": true/false, "englishTranslation": "translation if not English, or original if English"}`;

  const raw = await callAI(system, `Detect language and translate if needed: "${message}"`, 200);
  try {
    const match = raw?.replace(/```json|```/g, '').trim().match(/\{[\s\S]*\}/);
    if (match) {
      const parsed = JSON.parse(match[0]);
      return {
        originalLanguage: parsed.language || 'Unknown',
        englishText: parsed.englishTranslation || message,
        isMultilingual: !parsed.isEnglish
      };
    }
  } catch {}
  return { originalLanguage: 'English', englishText: message, isMultilingual: false };
}

// ─── Translate reply back to original language ────────────────────────────────
export async function translateReply(englishReply, targetLanguage) {
  if (!OPENROUTER_KEY || targetLanguage === 'English') return englishReply;
  const text = await callAI(
    `Translate the following message to ${targetLanguage}. Keep the same tone and style. Output ONLY the translated text.`,
    englishReply, 200
  );
  return text || englishReply;
}

// ─── MD System Prompt ─────────────────────────────────────────────────────────
const MD_SYSTEM = `You are drafting WhatsApp replies for the Managing Director of Sobha Realty, a premium real estate developer in Dubai.

SPECIAL MESSAGE TYPES:
- If message starts with '📄': It's a document/PDF they sent. Acknowledge receipt of the document specifically, mention you'll review it.
- If message starts with '🎤': It's a voice message. Acknowledge you received their voice message and respond to the transcribed content if available.
- For all other messages: respond directly to what was said.

THE MD'S COMMUNICATION STYLE:

COMMUNICATION STYLE:
- ALWAYS use sender's FIRST NAME naturally
- ALWAYS address the SPECIFIC content of their message — never generic
- 1-3 sentences MAXIMUM — WhatsApp not email
- Warm but decisive and confident
- End with ONE clear next step
- NEVER say: "Certainly!", "Absolutely!", "I hope this finds you well"
- NEVER start with "I"
- No emojis unless sender used them
- For property inquiries: acknowledge their specific interest
- For scheduling: "let me check and revert" — never commit to specific times

OUTPUT ONLY the reply text. No labels, no quotes, no markdown.`;

// ─── Generate 3 reply options ─────────────────────────────────────────────────
export async function generateReplyOptions(contact, incomingMessage, previousMessages = [], originalLanguage = 'English') {
  if (!OPENROUTER_KEY) return fallbackOptions(contact, incomingMessage);

  const firstName = (contact.name || 'there').split(' ')[0];
  const history = previousMessages.slice(-4).map(m => `${m.direction === 'incoming' ? firstName : 'MD'}: ${m.body}`).join('\n');

  const ctx = [
    `Sender first name: ${firstName}`,
    contact.designation && `Role: ${contact.designation}`,
    contact.company && `Company: ${contact.company}`,
    contact.region && `Region: ${contact.region}`,
    contact.tag && `Priority: ${contact.tag}`,
    contact.bio && `Background: ${contact.bio}`,
    contact.notes && `Notes: ${contact.notes}`,
    history && `\nRecent chat:\n${history}`,
  ].filter(Boolean).join('\n');

  const langNote = originalLanguage !== 'English' ? `\nNote: Original message was in ${originalLanguage}. Generate replies in English first.` : '';

  const prompt = `CONTACT:\n${ctx}\n\nMESSAGE (English): "${incomingMessage}"${langNote}\n\nGenerate 3 reply options as JSON array:\n- Option 1: Warm and personal\n- Option 2: Action-oriented, clear next step\n- Option 3: Brief and decisive\nReturn ONLY valid JSON: ["reply1", "reply2", "reply3"]`;

  const raw = await callAI(MD_SYSTEM, prompt, 500);
  if (raw) {
    try {
      const match = raw.replace(/```json|```/g, '').trim().match(/\[[\s\S]*\]/);
      if (match) {
        const parsed = JSON.parse(match[0]);
        if (Array.isArray(parsed) && parsed.length >= 3 && parsed.every(s => typeof s === 'string' && s.length > 5)) {
          // Translate back if needed
          if (originalLanguage !== 'English') {
            const translated = await Promise.all(parsed.slice(0, 3).map(r => translateReply(r, originalLanguage)));
            return translated;
          }
          return parsed.slice(0, 3);
        }
      }
    } catch (e) { console.warn('Parse failed:', e.message); }
  }

  const single = await generateReply(contact, incomingMessage, previousMessages);
  const firstName2 = (contact.name || '').split(' ')[0];
  return [single, `${firstName2 ? firstName2 + ', ' : ''}noted — will revert shortly.`, `Got it${firstName2 ? ', ' + firstName2 : ''}. Let me look into this.`];
}

export async function generateReply(contact, incomingMessage, previousMessages = []) {
  if (!OPENROUTER_KEY) return fallbackReply(contact, incomingMessage);
  const firstName = (contact.name || '').split(' ')[0];
  const ctx = `Sender: ${contact.name} (use: ${firstName})\n${contact.notes ? `Notes: ${contact.notes}` : ''}`;
  const text = await callAI(MD_SYSTEM, `${ctx}\n\nMessage: "${incomingMessage}"\n\nWrite the MD's reply:`, 150);
  return text || fallbackReply(contact, incomingMessage);
}

// ─── AI Brief — bullet points ─────────────────────────────────────────────────
export async function generateContactBrief(contact, recentMessages = [], apifyData = null) {
  const system = `You are giving the MD a quick summary of a contact's conversation. Write ONLY bullet points, max 4.
Format: • [point]
Only include: who this person is (name, role/company if known), then what was discussed message by message from start to finish.
Keep it short and plain. No analysis, no suggested approach, no sensitivity notes, no corporate language. Just who + what happened in the chat end to end.
Plain text only — no markdown, no bold.`;
  const history = recentMessages.slice(0, 5).map(m => `${m.direction === 'incoming' ? 'THEM' : 'MD'}: ${m.body}`).join('\n');
  const webInfo = apifyData?.length ? `Web:\n${apifyData.slice(0, 3).map(r => `- ${r.title}: ${(r.description || '').slice(0, 80)}`).join('\n')}` : '';

  const ctx = [
    `Name: ${contact.name}`,
    contact.designation && `Role: ${contact.designation}`,
    contact.company && `Company: ${contact.company}`,
    contact.region && `Region: ${contact.region}`,
    contact.tag && `Tier: ${contact.tag}`,
    contact.bio && `Bio: ${contact.bio}`,
    contact.notes && `Notes: ${contact.notes}`,
    history && `Messages:\n${history}`,
    webInfo,
  ].filter(Boolean).join('\n');

  const text = await callAI(system, `Brief:\n${ctx}`, 300);
  return text || '• No additional context available.';
}

// ─── Full intelligence profile for PDF ───────────────────────────────────────
export async function generateIntelligenceProfile(contact, webResults = [], recentMessages = []) {
  const system = `Create a structured intelligence profile. Use exactly these sections:

SNAPSHOT:
- Current roles: [value]
- Company: [value]
- Region: [value]
- Background: [value]
- Priority tier: [value]

PROFILE:
[2-3 sentence professional profile]

KEY HIGHLIGHTS:
• [highlight 1]
• [highlight 2]
• [highlight 3]
• [highlight 4]

RELATIONSHIP CONTEXT:
• [relationship to MD]
• [what they typically discuss]
• [communication style]

CONVERSATION INTELLIGENCE:
• [key sensitivity]
• [recommended approach]
• [talking points]

Plain text only. No markdown.`;

  const webInfo = webResults.slice(0, 4).map(r => `- ${r.title}: ${(r.description || '').slice(0, 150)}`).join('\n');
  const msgs = recentMessages.slice(0, 6).map(m => `${m.direction === 'incoming' ? 'THEM' : 'MD'}: ${m.body}`).join('\n');

  const ctx = [
    `Name: ${contact.name}`,
    contact.designation && `Role: ${contact.designation}`,
    contact.company && `Company: ${contact.company}`,
    contact.region && `Region: ${contact.region}`,
    contact.tag && `Tier: ${contact.tag}`,
    contact.bio && `Bio: ${contact.bio}`,
    contact.notes && `Notes: ${contact.notes}`,
    webInfo && `\nWeb research:\n${webInfo}`,
    msgs && `\nRecent messages:\n${msgs}`,
  ].filter(Boolean).join('\n');

  const text = await callAI(system, `Create profile:\n${ctx}`, 900);
  return text || `SNAPSHOT:\n- Name: ${contact.name}\n\nPROFILE:\nNo information available.\n\nKEY HIGHLIGHTS:\n• Contact registered in system`;
}

// ─── Analytics AI brief ───────────────────────────────────────────────────────
export async function generateAnalyticsBrief(stats) {
  const system = `Write an executive communication brief for an MD. 5-7 bullet points. Focus on insights and action items. Be direct.`;
  const prompt = `Stats for ${stats.period}:
- Received: ${stats.totalReceived} messages
- Replied: ${stats.totalSent}
- Response rate: ${stats.responseRate}%
- Unacknowledged: ${stats.unacknowledged}
- VVIP contacts: ${stats.vvipCount}
- Top contact: ${stats.topContact}
- Most active hour: ${stats.peakHour}:00

Write executive brief:`;
  const text = await callAI(system, prompt, 350);
  return text || '• Communication data loaded.';
}

// ─── Document summarization ───────────────────────────────────────────────────
export async function summarizeDocument(textContent, fileName = 'document') {
  if (!textContent) return null;

  const system = 'You are summarizing a business document for an MD. STRICT RULES: 1) Output ONLY bullet points, no paragraphs, no headers 2) Each bullet starts with a plain bullet character and a space 3) No markdown bold (**text**), no asterisks, no hash symbols 4) Maximum 8 bullets 5) Each bullet is one clear concise fact 6) Executive language only. Output format: bullet point 1 newline bullet point 2 etc.';

  const prompt = 'Summarize this document "' + fileName + '" in bullet points only (no markdown, no bold, no paragraphs):\n\n' + textContent.slice(0, 4000);

  let text = await callAI(system, prompt, 500);
  if (!text) return '📄 ' + fileName + ' — received';

  // Strip any markdown that leaked through
  text = text
    .replace(/\*\*([^*]+)\*\*/g, '$1')  // remove **bold**
    .replace(/\*([^*]+)\*/g, '$1')       // remove *italic*
    .replace(/#{1,6}\s/g, '')            // remove headers
    .replace(/^[-–—]\s/gm, '• ')         // normalize bullets
    .replace(/^\d+\.\s/gm, '• ')         // convert numbered to bullets
    .trim();

  // Prefix with document name
  return '📄 ' + fileName + '\n' + text;
}

// ─── Voice transcription via AssemblyAI (free tier: 185 hrs/month) ────────────
export async function transcribeAudio(audioBuffer) {
  if (!audioBuffer) return '[Voice message]';

  const ASSEMBLY_KEY = process.env.ASSEMBLYAI_API_KEY;
  const sizeKB = Math.round(audioBuffer.length / 1024);
  console.log('Transcribing audio:', sizeKB + 'KB');

  if (!ASSEMBLY_KEY) {
    console.warn('ASSEMBLYAI_API_KEY not set — transcription unavailable');
    return '[Voice message ' + sizeKB + 'KB — set ASSEMBLYAI_API_KEY in .env for transcription]';
  }

  try {
    // Step 1: Upload audio buffer — Uint8Array works reliably across all Node versions
    const uint8 = audioBuffer instanceof Uint8Array ? audioBuffer : new Uint8Array(audioBuffer);

    const uploadRes = await fetch('https://api.assemblyai.com/v2/upload', {
      method: 'POST',
      headers: {
        'Authorization': ASSEMBLY_KEY,
        'Content-Type': 'application/octet-stream'
      },
      body: uint8
    });

    if (!uploadRes.ok) {
      const errText = await uploadRes.text().catch(() => '');
      console.error('AssemblyAI upload failed:', uploadRes.status, errText.slice(0, 300));
      return '[Voice message — upload failed]';
    }

    const uploadJson = await uploadRes.json();
    const upload_url = uploadJson.upload_url;
    if (!upload_url) {
      console.error('AssemblyAI upload returned no URL:', JSON.stringify(uploadJson));
      return '[Voice message — upload failed, no URL]';
    }
    console.log('Audio uploaded to AssemblyAI');

    // Step 2: Request transcription
    const transcriptRes = await fetch('https://api.assemblyai.com/v2/transcript', {
      method: 'POST',
      headers: {
        'Authorization': ASSEMBLY_KEY,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ audio_url: upload_url, speech_models: ['universal-2'] })
    });

    if (!transcriptRes.ok) {
      const errText = await transcriptRes.text().catch(() => '');
      console.error('AssemblyAI transcript request failed:', transcriptRes.status, errText.slice(0, 300));
      return '[Voice message — transcription request failed]';
    }

    const transcriptJson = await transcriptRes.json();
    const id = transcriptJson.id;
    if (!id) {
      console.error('AssemblyAI returned no ID:', JSON.stringify(transcriptJson));
      return '[Voice message — no transcript ID]';
    }
    console.log('Transcription started, ID:', id);

    // Step 3: Poll for result (max 60s — 12 x 5s)
    for (let i = 0; i < 12; i++) {
      await new Promise(r => setTimeout(r, 5000));
      const pollRes = await fetch('https://api.assemblyai.com/v2/transcript/' + id, {
        headers: { 'Authorization': ASSEMBLY_KEY }
      });
      const pollData = await pollRes.json();
      console.log('Poll', i + 1, '— status:', pollData.status);

      if (pollData.status === 'completed') {
        const text = (pollData.text || '').trim();
        console.log('Transcribed:', text.slice(0, 100));
        return text || '[Voice message — empty transcript]';
      }
      if (pollData.status === 'error') {
        console.error('AssemblyAI error:', pollData.error);
        return '[Voice message — transcription error: ' + (pollData.error || 'unknown') + ']';
      }
    }

    return '[Voice message — transcription timeout]';
  } catch (e) {
    console.error('transcribeAudio error:', e.message, e.stack);
    return '[Voice message received]';
  }
}

export async function transcribeWithWhisper(audioBuffer) {
  return transcribeAudio(audioBuffer);
}

// ─── Apify search ─────────────────────────────────────────────────────────────
export async function searchPersonApify(query) {
  if (!APIFY_TOKEN) return [];
  try {
    const res = await fetch(`https://api.apify.com/v2/acts/apify~google-search-scraper/runs?token=${APIFY_TOKEN}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ queries: query, maxPagesPerQuery: 1, resultsPerPage: 8, countryCode: 'ae' })
    });
    if (!res.ok) return [];
    const run = await res.json();
    const runId = run?.data?.id;
    if (!runId) return [];
    for (let i = 0; i < 8; i++) {
      await new Promise(r => setTimeout(r, 4000));
      const s = await fetch(`https://api.apify.com/v2/actor-runs/${runId}?token=${APIFY_TOKEN}`).then(r => r.json());
      if (s?.data?.status === 'SUCCEEDED') {
        const items = await fetch(`https://api.apify.com/v2/datasets/${s.data.defaultDatasetId}/items?token=${APIFY_TOKEN}&limit=8`).then(r => r.json());
        return (items?.[0]?.organicResults || []).slice(0, 6).map(r => ({ title: r.title || '', description: r.description || r.snippet || '', url: r.url || '' }));
      }
      if (['FAILED', 'ABORTED'].includes(s?.data?.status)) break;
    }
    return [];
  } catch (err) { console.error('Apify:', err.message); return []; }
}

// ─── Fallbacks ────────────────────────────────────────────────────────────────
function fallbackReply(contact, message) {
  const name = (contact.name || '').split(' ')[0];
  const g = name ? `${name}, ` : '';
  const m = (message || '').toLowerCase();
  if (m.includes('buy') || m.includes('property') || m.includes('sobha') || m.includes('villa') || m.includes('bhk')) return `${g}thank you for your interest — let me connect you with the right person for the best options.`;
  if (m.includes('meet') || m.includes('call') || m.includes('available')) return `${g}let me check my schedule and revert with available slots.`;
  if (m.includes('price') || m.includes('cost') || m.includes('deal')) return `${g}let me pull the latest details and get back to you shortly.`;
  if (m.includes('hi') || m.includes('hello') || m.includes('hey') || m.includes('salam')) return `${g}good to hear from you — how can I help?`;
  return `${g}received, will revert shortly.`;
}

function fallbackOptions(contact, message) {
  const s = fallbackReply(contact, message);
  const n = (contact.name || '').split(' ')[0];
  return [s, `${n ? n + ', ' : ''}noted — will revert.`, `Got it${n ? ', ' + n : ''}. Looking into this.`];
}

// ─── Fetch and analyze web links from Apify results ──────────────────────────
export async function analyzeWebLinks(webResults) {
  if (!webResults || !webResults.length || !OPENROUTER_KEY) return null;
  const system = 'Analyze these web search results about a business professional. Write a concise intelligence summary as bullet points (max 8). Cover: current role, background, business focus, recent news. Plain text only.';
  const content = webResults.slice(0, 6).map((r, i) => 'Source ' + (i+1) + ': ' + (r.title || '') + ' — ' + (r.description || '').slice(0, 120)).join(' | ');
  const text = await callAI(system, 'Analyze: ' + content, 400);
  return text || null;
}

// ─── Generate 24h live summary ────────────────────────────────────────────────
export async function generateLiveSummary(conversations) {
  if (!conversations || !conversations.length || !OPENROUTER_KEY) return null;
  const system = 'You are briefing an MD on their last 24 hours of WhatsApp activity. Write 4-8 bullet points. Each bullet mentions the contact name and context. Format: bullet contact name colon what happened status. Include who is unacknowledged. Plain text only.';
  const lines = conversations.map(function(conv) {
    return '- ' + conv.name + ' (' + (conv.tag || 'Normal') + '): ' + (conv.lastMessage || 'no message') + ' [' + conv.status + ']';
  });
  const prompt = 'WhatsApp activity summary: ' + lines.join(' | ') + '. Write the executive brief:';
  const text = await callAI(system, prompt, 500);
  return text || null;
}

// ─── Generate per-contact chat summary for Live view ─────────────────────────
export async function generateChatSummary(contactName, messages) {
  if (!messages || !messages.length || !OPENROUTER_KEY) return null;
  const system = 'Summarize this WhatsApp conversation in 1-2 sentences. Focus on: what they discussed, current status, any pending action. Be direct and factual.';
  const history = messages.slice(0, 6).map(function(m) {
    return (m.direction === 'incoming' ? contactName : 'MD') + ': ' + m.body;
  }).join(' | ');
  const text = await callAI(system, 'Summarize conversation with ' + contactName + ': ' + history, 100);
  return text || null;
}
