const OPENROUTER_KEY = process.env.OPENROUTER_KEY;
const APIFY_TOKEN = process.env.APIFY_TOKEN;

// ─── Available models for the dashboard selector ──────────────────────────────
export const AVAILABLE_MODELS = [
  // Free models (no cost)
  { id: 'meta-llama/llama-4-scout:free',     label: 'Llama 4 Scout',      tier: 'free',  note: 'Fast, good quality' },
  { id: 'meta-llama/llama-4-maverick:free',  label: 'Llama 4 Maverick',   tier: 'free',  note: 'Best free model' },
  { id: 'deepseek/deepseek-r1:free',         label: 'DeepSeek R1',        tier: 'free',  note: 'Strong reasoning' },
  { id: 'openrouter/auto',                   label: 'Auto (best free)',    tier: 'free',  note: 'OpenRouter picks best' },
  // Paid models (uses your OpenRouter credits)
  { id: 'anthropic/claude-sonnet-4-5',       label: 'Claude Sonnet 4.5',  tier: 'paid',  note: '~$0.003/reply' },
  { id: 'openai/gpt-4o',                     label: 'GPT-4o',             tier: 'paid',  note: '~$0.005/reply' },
  { id: 'openai/gpt-4o-mini',                label: 'GPT-4o Mini',        tier: 'paid',  note: '~$0.0002/reply' },
  { id: 'google/gemini-2.5-flash',           label: 'Gemini 2.5 Flash',   tier: 'paid',  note: '~$0.001/reply' },
  { id: 'anthropic/claude-haiku-4-5',        label: 'Claude Haiku 4.5',   tier: 'paid',  note: '~$0.001/reply — fast' },
];

// Default model — best free option
let activeModel = process.env.AI_MODEL || 'meta-llama/llama-4-maverick:free';

export function setActiveModel(modelId) {
  const found = AVAILABLE_MODELS.find(m => m.id === modelId);
  if (found) { activeModel = modelId; return true; }
  return false;
}
export function getActiveModel() { return activeModel; }

// ─── Core OpenRouter call ─────────────────────────────────────────────────────
async function callAI(systemPrompt, userPrompt, maxTokens = 200) {
  if (!OPENROUTER_KEY) {
    console.warn('OPENROUTER_KEY not set — using fallback');
    return null;
  }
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
        model: activeModel,
        max_tokens: maxTokens,
        temperature: 0.6,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt }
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
    console.error('AI error:', err.message);
    return null;
  }
}

// ─── MD System Prompt ─────────────────────────────────────────────────────────
// Fine-tuned for: MD of Sobha Realty Dubai
// Business context: premium real estate, Gulf business culture
// Communication style: direct, warm, relationship-first, always forward-moving
const MD_SYSTEM = `You are drafting WhatsApp replies for the Managing Director of Sobha Realty, a premium real estate developer in Dubai.

THE MD'S COMMUNICATION STYLE:
- Always uses the sender's FIRST NAME in the reply — never skip this
- Acknowledges the SPECIFIC content of their message — never give a generic reply
- 1-3 sentences MAXIMUM — this is WhatsApp, not email
- Warm but decisive — confident, not subservient
- Ends with ONE clear next step to move the conversation forward
- Never says: "Certainly!", "Absolutely!", "Of course!", "I hope this finds you well", "Greetings"
- Never starts a sentence with "I" — vary the opening
- No emojis unless the sender used them first
- For property inquiries: acknowledge their specific interest, offer personal assistance
- For scheduling: "let me check and revert" — never commit to specific times
- For personal messages: warm, brief, genuine — not corporate
- Gulf business culture: respectful but equal in tone

OUTPUT ONLY the reply text. No labels, no quotes, no markdown, no explanation.`;

// ─── Generate 3 reply options ─────────────────────────────────────────────────
export async function generateReplyOptions(contact, incomingMessage, previousMessages = []) {
  if (!OPENROUTER_KEY) return fallbackOptions(contact, incomingMessage);

  const history = previousMessages.slice(-4)
    .map(m => `${m.direction === 'incoming' ? (contact.name || 'THEM') : 'MD'}: ${m.body}`)
    .join('\n');

  const contactCtx = [
    `Sender first name: ${(contact.name || 'Unknown').split(' ')[0]}`,
    `Full name: ${contact.name || 'Unknown'}`,
    contact.designation && `Their role: ${contact.designation}`,
    contact.company && `Their company: ${contact.company}`,
    contact.region && `Their region: ${contact.region}`,
    contact.tag && `Priority tier: ${contact.tag}`,
    contact.preferred_form && `Address them as: ${contact.preferred_form}`,
    contact.bio && `Background: ${contact.bio}`,
    contact.notes && `Private notes: ${contact.notes}`,
    history && `\nRecent conversation:\n${history}`,
  ].filter(Boolean).join('\n');

  const prompt = `CONTACT INFO:
${contactCtx}

THEIR WHATSAPP MESSAGE:
"${incomingMessage}"

Generate exactly 3 different WhatsApp reply options as a JSON array of 3 strings.
- Option 1: Warm and personal — uses their name, acknowledges message specifically, builds rapport
- Option 2: Action-oriented — direct response to their request, clear next step
- Option 3: Brief and authoritative — short acknowledgment, moves to next step

CRITICAL RULES:
- Each reply MUST use their first name naturally
- Each reply MUST address what they actually said — no generic responses
- Maximum 2 sentences per reply
- Return ONLY a valid JSON array like: ["reply1", "reply2", "reply3"]
- No markdown, no explanation, just the JSON array`;

  const raw = await callAI(MD_SYSTEM, prompt, 400);

  if (raw) {
    try {
      const cleaned = raw.replace(/```json|```/g, '').trim();
      // Find JSON array in response
      const match = cleaned.match(/\[[\s\S]*\]/);
      if (match) {
        const parsed = JSON.parse(match[0]);
        if (Array.isArray(parsed) && parsed.length >= 3 && parsed.every(s => typeof s === 'string' && s.length > 5)) {
          return parsed.slice(0, 3);
        }
      }
    } catch (e) {
      console.warn('Options parse failed:', e.message, '| Raw:', raw.slice(0, 100));
    }
  }

  // Fallback: generate single reply and create variants
  const single = await generateReply(contact, incomingMessage, previousMessages);
  const firstName = (contact.name || '').split(' ')[0] || 'there';
  return [
    single,
    `${firstName}, thanks for reaching out — let me look into this and revert shortly.`,
    `Noted, ${firstName}. Will follow up with you shortly.`,
  ];
}

// ─── Generate single best reply ───────────────────────────────────────────────
export async function generateReply(contact, incomingMessage, previousMessages = []) {
  if (!OPENROUTER_KEY) return fallbackReply(contact, incomingMessage);

  const history = previousMessages.slice(-3)
    .map(m => `${m.direction === 'incoming' ? (contact.name || 'THEM') : 'MD'}: ${m.body}`)
    .join('\n');

  const ctx = [
    `Sender: ${contact.name || 'Unknown'} (use first name: ${(contact.name || 'Unknown').split(' ')[0]})`,
    contact.designation && `Role: ${contact.designation}`,
    contact.company && `Company: ${contact.company}`,
    contact.tag && `Priority: ${contact.tag}`,
    contact.notes && `Notes: ${contact.notes}`,
    history && `Recent chat:\n${history}`,
  ].filter(Boolean).join('\n');

  const text = await callAI(MD_SYSTEM, `${ctx}\n\nMessage: "${incomingMessage}"\n\nWrite the MD's reply:`, 150);
  return text || fallbackReply(contact, incomingMessage);
}

// ─── AI Intelligence Brief ────────────────────────────────────────────────────
export async function generateContactBrief(contact, recentMessages = [], apifyData = null) {
  const system = `You are a chief of staff briefing the MD before a WhatsApp conversation.
Write a concise intelligence brief in plain prose — no bullet points, no markdown, no bold.
Max 100 words. Cover: who they are, their likely intent, relationship context, one key sensitivity.
Be direct — the MD needs this in 10 seconds.`;

  const history = recentMessages.slice(0, 5)
    .map(m => `${m.direction === 'incoming' ? 'THEM' : 'MD'}: ${m.body}`).join('\n');

  const webInfo = apifyData?.length
    ? `Web results: ${apifyData.slice(0, 3).map(r => `${r.title}: ${(r.description || '').slice(0, 80)}`).join(' | ')}`
    : '';

  const ctx = [
    `Name: ${contact.name}`,
    contact.designation && `Role: ${contact.designation}`,
    contact.company && `Company: ${contact.company}`,
    contact.region && `Region: ${contact.region}`,
    contact.tag && `Tier: ${contact.tag}`,
    contact.bio && `Bio: ${contact.bio}`,
    contact.notes && `Notes: ${contact.notes}`,
    history && `Recent messages:\n${history}`,
    webInfo,
  ].filter(Boolean).join('\n');

  const text = await callAI(system, `Contact:\n${ctx}\n\nWrite the brief:`, 200);
  return text || 'No additional context available for this contact.';
}

// ─── Apify web search ─────────────────────────────────────────────────────────
export async function searchPersonApify(query) {
  if (!APIFY_TOKEN) return [];
  try {
    const res = await fetch(
      `https://api.apify.com/v2/acts/apify~google-search-scraper/runs?token=${APIFY_TOKEN}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          queries: query, maxPagesPerQuery: 1,
          resultsPerPage: 5, countryCode: 'ae', languageCode: 'en'
        })
      }
    );
    if (!res.ok) return [];
    const run = await res.json();
    const runId = run?.data?.id;
    if (!runId) return [];

    for (let i = 0; i < 6; i++) {
      await new Promise(r => setTimeout(r, 5000));
      const s = await fetch(`https://api.apify.com/v2/actor-runs/${runId}?token=${APIFY_TOKEN}`);
      const sd = await s.json();
      if (sd?.data?.status === 'SUCCEEDED') {
        const dsId = sd.data.defaultDatasetId;
        const items = await fetch(`https://api.apify.com/v2/datasets/${dsId}/items?token=${APIFY_TOKEN}&limit=5`).then(r => r.json());
        return (items?.[0]?.organicResults || []).slice(0, 4).map(r => ({
          title: r.title || '', description: r.description || r.snippet || '', url: r.url || ''
        }));
      }
      if (['FAILED', 'ABORTED'].includes(sd?.data?.status)) break;
    }
    return [];
  } catch (err) {
    console.error('Apify:', err.message);
    return [];
  }
}

// ─── Smart fallback replies (when AI unavailable) ─────────────────────────────
function fallbackReply(contact, message) {
  const name = (contact.name || '').split(' ')[0];
  const greet = name ? `${name}, ` : '';
  const m = (message || '').toLowerCase();
  if (m.includes('buy') || m.includes('property') || m.includes('apartment') || m.includes('villa') || m.includes('bhk') || m.includes('sobha'))
    return `${greet}thank you for your interest — let me have the right person reach out with our best available options.`;
  if (m.includes('meet') || m.includes('call') || m.includes('schedule') || m.includes('available'))
    return `${greet}let me check my schedule and revert with available slots.`;
  if (m.includes('price') || m.includes('cost') || m.includes('rate') || m.includes('deal'))
    return `${greet}let me pull the latest details and get back to you shortly.`;
  if (m.includes('hi') || m.includes('hello') || m.includes('hey'))
    return `${greet}good to hear from you — how can I help?`;
  if (m.includes('dinner') || m.includes('lunch') || m.includes('food') || m.includes('restaurant'))
    return `${greet}great place — always a good choice. How are things going your end?`;
  return `${greet}received, will revert shortly.`;
}

function fallbackOptions(contact, message) {
  const single = fallbackReply(contact, message);
  const name = (contact.name || '').split(' ')[0] || '';
  return [
    single,
    `${name ? name + ', ' : ''}noted — will get back to you shortly.`,
    `${name ? name + ' — ' : ''}let me look into this and revert.`,
  ];
}
