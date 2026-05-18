const OPENROUTER_KEY = process.env.OPENROUTER_KEY;
const APIFY_TOKEN = process.env.APIFY_TOKEN;

// ─── Available models ─────────────────────────────────────────────────────────
export const AVAILABLE_MODELS = [
  { id: 'meta-llama/llama-4-maverick:free',  label: 'Llama 4 Maverick',   tier: 'free', note: 'Best free — fast & smart' },
  { id: 'meta-llama/llama-4-scout:free',     label: 'Llama 4 Scout',      tier: 'free', note: 'Fastest free model' },
  { id: 'deepseek/deepseek-r1:free',         label: 'DeepSeek R1',        tier: 'free', note: 'Strong reasoning' },
  { id: 'openrouter/auto',                   label: 'Auto (best free)',    tier: 'free', note: 'OpenRouter picks best' },
  { id: 'anthropic/claude-sonnet-4-5',       label: 'Claude Sonnet 4.5',  tier: 'paid', note: '~$0.003/reply' },
  { id: 'openai/gpt-4o',                     label: 'GPT-4o',             tier: 'paid', note: '~$0.005/reply' },
  { id: 'openai/gpt-4o-mini',                label: 'GPT-4o Mini',        tier: 'paid', note: '~$0.0002/reply' },
  { id: 'google/gemini-2.5-flash',           label: 'Gemini 2.5 Flash',   tier: 'paid', note: '~$0.001/reply' },
  { id: 'anthropic/claude-haiku-4-5',        label: 'Claude Haiku 4.5',   tier: 'paid', note: '~$0.001/reply — fast' },
];

let activeModel = process.env.AI_MODEL || 'meta-llama/llama-4-maverick:free';
export function setActiveModel(id) {
  if (AVAILABLE_MODELS.find(m => m.id === id)) { activeModel = id; return true; }
  return false;
}
export function getActiveModel() { return activeModel; }

// ─── Core AI call via OpenRouter ─────────────────────────────────────────────
async function callAI(system, user, maxTokens = 250, forceModel = null) {
  if (!OPENROUTER_KEY) return null;
  try {
    const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${OPENROUTER_KEY}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': 'https://md-console.app',
        'X-Title': 'MD Console'
      },
      body: JSON.stringify({
        model: forceModel || activeModel,
        max_tokens: maxTokens,
        temperature: 0.55,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user }
        ]
      })
    });
    if (!res.ok) {
      const err = await res.text();
      console.error(`OpenRouter ${res.status}:`, err.slice(0, 200));
      return null;
    }
    const json = await res.json();
    return json?.choices?.[0]?.message?.content?.trim() || null;
  } catch (err) {
    console.error('AI call error:', err.message);
    return null;
  }
}

// ─── Voice transcription via OpenRouter Whisper ───────────────────────────────
export async function transcribeAudio(audioBuffer, mimeType = 'audio/ogg') {
  if (!OPENROUTER_KEY || !audioBuffer) return null;
  try {
    // Convert buffer to base64 for OpenRouter audio
    const base64 = audioBuffer.toString('base64');
    const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${OPENROUTER_KEY}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': 'https://md-console.app',
        'X-Title': 'MD Console'
      },
      body: JSON.stringify({
        model: 'openai/whisper',
        messages: [{
          role: 'user',
          content: [{
            type: 'input_audio',
            input_audio: { data: base64, format: 'wav' }
          }]
        }]
      })
    });
    if (!res.ok) {
      // Fallback: use text model to acknowledge
      return '[Voice message received — transcription unavailable]';
    }
    const json = await res.json();
    return json?.choices?.[0]?.message?.content?.trim() || '[Voice message]';
  } catch (err) {
    console.error('Transcription error:', err.message);
    return '[Voice message received]';
  }
}

// ─── Document/PDF summary ─────────────────────────────────────────────────────
export async function summarizeDocument(textContent, fileName = 'document') {
  if (!textContent) return null;
  const system = `You are summarizing a business document for an MD.
Provide a concise point-wise overview. Format as:
**Document: [filename]**
• Key point 1
• Key point 2
• Key point 3
(max 8 bullet points, executive-level language, no fluff)`;

  const text = await callAI(system, `Summarize this document:\n\n${textContent.slice(0, 4000)}`, 400);
  return text || `Document received: ${fileName}`;
}

// ─── MD-LEVEL REPLY SYSTEM ────────────────────────────────────────────────────
const MD_SYSTEM = `You are drafting WhatsApp replies for the Managing Director of Sobha Realty, a premium real estate developer in Dubai.

THE MD'S COMMUNICATION STYLE:
- ALWAYS use sender's FIRST NAME naturally in the reply
- ALWAYS address the SPECIFIC content of their message — never give generic replies
- 1-3 sentences MAXIMUM — WhatsApp, not email
- Warm but decisive and confident
- End with ONE clear next step
- NEVER say: "Certainly!", "Absolutely!", "Of course!", "I hope this finds you well"
- NEVER start with "I"
- No emojis unless sender used them
- For property inquiries: acknowledge their specific property/area of interest
- For scheduling: "let me check and revert" — never commit to times
- For personal messages: warm, brief, genuine

OUTPUT ONLY the reply text. No labels, no quotes, no markdown.`;

export async function generateReplyOptions(contact, incomingMessage, previousMessages = []) {
  if (!OPENROUTER_KEY) return fallbackOptions(contact, incomingMessage);

  const firstName = (contact.name || 'there').split(' ')[0];
  const history = previousMessages.slice(-4)
    .map(m => `${m.direction === 'incoming' ? firstName : 'MD'}: ${m.body}`).join('\n');

  const ctx = [
    `Sender first name: ${firstName}`,
    `Full name: ${contact.name || 'Unknown'}`,
    contact.designation && `Their role: ${contact.designation}`,
    contact.company && `Their company: ${contact.company}`,
    contact.region && `Their region: ${contact.region}`,
    contact.tag && `Priority: ${contact.tag}`,
    contact.bio && `Background: ${contact.bio}`,
    contact.notes && `Notes: ${contact.notes}`,
    history && `\nConversation history:\n${history}`,
  ].filter(Boolean).join('\n');

  const prompt = `CONTACT:
${ctx}

THEIR MESSAGE: "${incomingMessage}"

Generate 3 WhatsApp reply options as JSON array.
Option 1: Warm and personal — uses name, acknowledges message specifically
Option 2: Action-oriented — direct response, clear next step
Option 3: Brief and decisive — short acknowledgment, moves forward

RULES:
- Each MUST use their first name (${firstName})
- Each MUST specifically address: "${incomingMessage}"
- Max 2 sentences each
- Return ONLY valid JSON: ["reply1", "reply2", "reply3"]`;

  const raw = await callAI(MD_SYSTEM, prompt, 500);
  if (raw) {
    try {
      const match = raw.replace(/```json|```/g, '').trim().match(/\[[\s\S]*\]/);
      if (match) {
        const parsed = JSON.parse(match[0]);
        if (Array.isArray(parsed) && parsed.length >= 3 && parsed.every(s => typeof s === 'string' && s.length > 5)) {
          return parsed.slice(0, 3);
        }
      }
    } catch (e) { console.warn('Parse failed:', e.message); }
  }

  const single = await generateReply(contact, incomingMessage, previousMessages);
  return [single, `${firstName}, noted — will revert shortly.`, `Got it, ${firstName}. Let me look into this.`];
}

export async function generateReply(contact, incomingMessage, previousMessages = []) {
  if (!OPENROUTER_KEY) return fallbackReply(contact, incomingMessage);
  const firstName = (contact.name || '').split(' ')[0];
  const ctx = `Sender: ${contact.name} (use: ${firstName})\n${contact.designation ? `Role: ${contact.designation}` : ''}\n${contact.notes ? `Notes: ${contact.notes}` : ''}`;
  const text = await callAI(MD_SYSTEM, `${ctx}\n\nMessage: "${incomingMessage}"\n\nWrite the MD's reply:`, 150);
  return text || fallbackReply(contact, incomingMessage);
}

// ─── AI Brief — bullet point format ──────────────────────────────────────────
export async function generateContactBrief(contact, recentMessages = [], apifyData = null) {
  const system = `You are briefing an MD before a WhatsApp conversation. Write in bullet points ONLY.
Format exactly:
• Who they are (role, company, background)
• Their likely intent / what they usually want
• Relationship context with the MD
• Key sensitivities or things to be aware of
• Suggested approach for this conversation

5 bullets maximum. Plain text only — no markdown bold, no headers.`;

  const history = recentMessages.slice(0, 5)
    .map(m => `${m.direction === 'incoming' ? 'THEM' : 'MD'}: ${m.body}`).join('\n');

  const webInfo = apifyData?.length
    ? `Web findings:\n${apifyData.slice(0, 3).map(r => `- ${r.title}: ${(r.description || '').slice(0, 100)}`).join('\n')}`
    : '';

  const ctx = [
    `Name: ${contact.name}`,
    contact.designation && `Role: ${contact.designation}`,
    contact.company && `Company: ${contact.company}`,
    contact.region && `Region: ${contact.region}`,
    contact.tag && `Priority tier: ${contact.tag}`,
    contact.bio && `Background: ${contact.bio}`,
    contact.notes && `Notes: ${contact.notes}`,
    history && `\nRecent messages:\n${history}`,
    webInfo,
  ].filter(Boolean).join('\n');

  const text = await callAI(system, `Generate intelligence brief:\n${ctx}`, 300);
  return text || '• No additional context available for this contact.';
}

// ─── Apify person search ──────────────────────────────────────────────────────
export async function searchPersonApify(query) {
  if (!APIFY_TOKEN) return [];
  try {
    const res = await fetch(
      `https://api.apify.com/v2/acts/apify~google-search-scraper/runs?token=${APIFY_TOKEN}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ queries: query, maxPagesPerQuery: 1, resultsPerPage: 8, countryCode: 'ae' })
      }
    );
    if (!res.ok) return [];
    const run = await res.json();
    const runId = run?.data?.id;
    if (!runId) return [];
    for (let i = 0; i < 8; i++) {
      await new Promise(r => setTimeout(r, 4000));
      const s = await fetch(`https://api.apify.com/v2/actor-runs/${runId}?token=${APIFY_TOKEN}`).then(r => r.json());
      if (s?.data?.status === 'SUCCEEDED') {
        const dsId = s.data.defaultDatasetId;
        const items = await fetch(`https://api.apify.com/v2/datasets/${dsId}/items?token=${APIFY_TOKEN}&limit=8`).then(r => r.json());
        return (items?.[0]?.organicResults || []).slice(0, 6).map(r => ({
          title: r.title || '', description: r.description || r.snippet || '', url: r.url || ''
        }));
      }
      if (['FAILED', 'ABORTED'].includes(s?.data?.status)) break;
    }
    return [];
  } catch (err) { console.error('Apify:', err.message); return []; }
}

// ─── Generate full intelligence profile for PDF ───────────────────────────────
export async function generateIntelligenceProfile(contact, webResults = [], recentMessages = []) {
  const system = `You are a chief of staff creating a professional intelligence profile document for an MD.
Generate a structured profile with these exact sections:

SNAPSHOT:
- Current roles: [value]
- Company: [value]
- Region: [value]
- Background: [value]
- Priority tier: [value]

PROFILE:
[2-3 sentence professional profile paragraph]

KEY HIGHLIGHTS:
• [highlight 1]
• [highlight 2]
• [highlight 3]
• [highlight 4]

RELATIONSHIP CONTEXT:
• [how they know the MD or potential relationship]
• [what they typically discuss/want]
• [communication style notes]

CONVERSATION INTELLIGENCE:
• [key sensitivity 1]
• [recommended approach]
• [talking points that resonate]

Return ONLY the structured text above. No markdown, no extra formatting.`;

  const webInfo = webResults.slice(0, 4)
    .map(r => `- ${r.title}: ${(r.description || '').slice(0, 150)}`).join('\n');
  const msgHistory = recentMessages.slice(0, 6)
    .map(m => `${m.direction === 'incoming' ? 'THEM' : 'MD'}: ${m.body}`).join('\n');

  const ctx = [
    `Name: ${contact.name}`,
    contact.designation && `Role: ${contact.designation}`,
    contact.company && `Company: ${contact.company}`,
    contact.region && `Region: ${contact.region}`,
    contact.tag && `Tier: ${contact.tag}`,
    contact.bio && `Bio: ${contact.bio}`,
    contact.notes && `Notes: ${contact.notes}`,
    contact.preferred_form && `Address as: ${contact.preferred_form}`,
    webInfo && `\nWeb research:\n${webInfo}`,
    msgHistory && `\nRecent messages:\n${msgHistory}`,
  ].filter(Boolean).join('\n');

  const text = await callAI(system, `Create intelligence profile:\n${ctx}`, 800);
  return text || `SNAPSHOT:\n- Name: ${contact.name}\n- Company: ${contact.company || 'N/A'}\n\nPROFILE:\nNo additional information available.\n\nKEY HIGHLIGHTS:\n• Contact registered in system`;
}

// ─── Analytics AI brief ───────────────────────────────────────────────────────
export async function generateAnalyticsBrief(stats) {
  const system = `You are a chief of staff writing an executive summary for the MD about their WhatsApp communication patterns. 
Write 4-6 bullet points only. Focus on what needs attention and what's working well. Executive tone.`;

  const prompt = `Communication stats:
- Total messages received: ${stats.totalReceived}
- Total replies sent: ${stats.totalSent}
- Response rate: ${stats.responseRate}%
- Unacknowledged: ${stats.unacknowledged}
- VVIP contacts messaged: ${stats.vvipCount}
- Average response time: ${stats.avgResponseTime}
- Most active contact: ${stats.topContact}
- Period: ${stats.period}

Write the executive brief:`;

  const text = await callAI(system, prompt, 300);
  return text || '• Communication data loaded — generating brief...';
}

// ─── Smart fallbacks ──────────────────────────────────────────────────────────
function fallbackReply(contact, message) {
  const name = (contact.name || '').split(' ')[0];
  const g = name ? `${name}, ` : '';
  const m = (message || '').toLowerCase();
  if (m.includes('buy') || m.includes('property') || m.includes('sobha') || m.includes('bhk') || m.includes('villa'))
    return `${g}thank you for your interest — let me connect you with the right person for the best available options.`;
  if (m.includes('meet') || m.includes('call') || m.includes('available') || m.includes('schedule'))
    return `${g}let me check my schedule and revert with available slots.`;
  if (m.includes('price') || m.includes('cost') || m.includes('deal') || m.includes('rate'))
    return `${g}let me pull the latest details and get back to you shortly.`;
  if (m.includes('hi') || m.includes('hello') || m.includes('hey') || m.includes('salam'))
    return `${g}good to hear from you — how can I help?`;
  if (m.includes('dinner') || m.includes('lunch') || m.includes('food') || m.includes('restaurant'))
    return `${g}great place — always a good choice. How are things on your end?`;
  return `${g}received, will revert shortly.`;
}

function fallbackOptions(contact, message) {
  const single = fallbackReply(contact, message);
  const name = (contact.name || '').split(' ')[0];
  return [
    single,
    `${name ? name + ', ' : ''}noted — will get back to you shortly.`,
    `Got it${name ? ', ' + name : ''} — let me look into this and revert.`,
  ];
}
