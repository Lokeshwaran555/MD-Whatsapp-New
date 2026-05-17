const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-2.0-flash-exp';
const APIFY_TOKEN = process.env.APIFY_TOKEN;

if (!GEMINI_API_KEY) console.warn('⚠️  GEMINI_API_KEY not set');

// ─── Simple rate limiter — max 15 calls/min to stay under free tier ───────────
const callLog = [];
function canCallGemini() {
  const now = Date.now();
  // Keep only calls in the last 60 seconds
  while (callLog.length && callLog[0] < now - 60000) callLog.shift();
  if (callLog.length >= 15) return false;
  callLog.push(now);
  return true;
}

async function callGemini(system, prompt, maxTokens = 250) {
  if (!GEMINI_API_KEY) return null;
  if (!canCallGemini()) {
    console.warn('Gemini rate limit — waiting 5s');
    await new Promise(r => setTimeout(r, 5000));
  }
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_API_KEY}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.55, maxOutputTokens: maxTokens, topP: 0.9 }
        })
      }
    );
    if (!res.ok) {
      const err = await res.text();
      console.error(`Gemini ${res.status}:`, err.slice(0, 200));
      return null;
    }
    const json = await res.json();
    return json?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || null;
  } catch (err) {
    console.error('Gemini error:', err.message);
    return null;
  }
}

// ─── MD-LEVEL REPLY SYSTEM ────────────────────────────────────────────────────
// Based on: MD of premium Dubai real estate company
// Style: Direct, warm, relationship-first, never over-commits
// Reference: Sobha Realty communication standards

const MD_SYSTEM_PROMPT = `You are drafting WhatsApp replies for the Managing Director of a premium real estate company in Dubai.

STYLE RULES — follow all of these strictly:
1. Use the sender's first name naturally — builds rapport
2. Acknowledge what they said specifically — never generic
3. 1-3 sentences only — this is WhatsApp, not email
4. Warm but decisive tone — the MD is confident, not servile
5. Always move the conversation forward with one clear next step
6. Never say: "Certainly!", "Absolutely!", "Of course!", "I hope this finds you well"
7. Never start with "I" — vary your openings
8. No emojis unless the sender used them
9. For property/business inquiries: show genuine interest, offer to connect personally
10. For scheduling: say "let me confirm and revert" — never commit to specific times
11. Gulf business culture: respectful but equal, use Sir/Ma'am only for very senior govt officials
12. The MD's name is never revealed in replies

Output ONLY the reply text. No labels, no quotes, no markdown, no preamble.`;

// Generate single best reply
export async function generateReply(contact, incomingMessage, previousMessages = []) {
  if (!GEMINI_API_KEY) return fallbackReply(contact, incomingMessage);

  const history = previousMessages.slice(-4)
    .map(m => `${m.direction === 'incoming' ? contact.name || 'THEM' : 'MD'}: ${m.body}`)
    .join('\n');

  const contactCtx = [
    `Sender name: ${contact.name || 'Unknown'}`,
    contact.designation && `Their role: ${contact.designation}`,
    contact.company && `Their company: ${contact.company}`,
    contact.region && `Their region: ${contact.region}`,
    contact.tag && `Priority tier: ${contact.tag}`,
    contact.preferred_form && `Address them as: ${contact.preferred_form}`,
    contact.bio && `Background: ${contact.bio}`,
    contact.notes && `Private notes about them: ${contact.notes}`,
    history && `\nRecent conversation:\n${history}`,
  ].filter(Boolean).join('\n');

  const prompt = `CONTACT INFO:\n${contactCtx}\n\nTHEIR MESSAGE:\n"${incomingMessage}"\n\nDraft the MD's WhatsApp reply:`;

  const text = await callGemini(MD_SYSTEM_PROMPT, prompt, 150);
  return text || fallbackReply(contact, incomingMessage);
}

// Generate 3 distinct reply options
export async function generateReplyOptions(contact, incomingMessage, previousMessages = []) {
  if (!GEMINI_API_KEY) {
    const fb = fallbackReply(contact, incomingMessage);
    return [fb, fb, fb];
  }

  const history = previousMessages.slice(-3)
    .map(m => `${m.direction === 'incoming' ? contact.name || 'THEM' : 'MD'}: ${m.body}`)
    .join('\n');

  const contactCtx = [
    `Sender: ${contact.name || 'Unknown'}`,
    contact.designation && `Role: ${contact.designation}`,
    contact.company && `Company: ${contact.company}`,
    contact.region && `Region: ${contact.region}`,
    contact.tag && `Priority: ${contact.tag}`,
    contact.bio && `Bio: ${contact.bio}`,
    contact.notes && `Notes: ${contact.notes}`,
    history && `Recent chat:\n${history}`,
  ].filter(Boolean).join('\n');

  const system = `${MD_SYSTEM_PROMPT}

Generate exactly 3 different reply options as a JSON array of 3 strings.
Make each option meaningfully different:
- Option 1: Personal and warm, uses their name, builds relationship
- Option 2: Direct and action-oriented, moves to next step immediately  
- Option 3: Brief and authoritative, acknowledges and delegates/defers

CRITICAL: Respond with ONLY a valid JSON array. No markdown, no explanation.
Example format: ["Reply one here", "Reply two here", "Reply three here"]`;

  const prompt = `CONTACT:\n${contactCtx}\n\nMESSAGE:\n"${incomingMessage}"\n\nGenerate 3 reply options as JSON array:`;

  const raw = await callGemini(system, prompt, 400);

  if (raw) {
    try {
      // Strip any markdown if present
      const cleaned = raw.replace(/```json|```/g, '').trim();
      const parsed = JSON.parse(cleaned);
      if (Array.isArray(parsed) && parsed.length >= 3 && parsed.every(s => typeof s === 'string' && s.length > 0)) {
        return parsed.slice(0, 3);
      }
    } catch (e) {
      console.warn('Options parse failed, trying single:', e.message);
    }
  }

  // Fallback: generate one good reply and create 3 variants
  const single = await generateReply(contact, incomingMessage, previousMessages);
  return [
    single,
    `${contact.name?.split(' ')[0] || 'Thanks'}, received. Will revert with more details shortly.`,
    `Noted — let me look into this and come back to you.`,
  ];
}

// Fallback when Gemini is unavailable
function fallbackReply(contact, message) {
  const firstName = contact.name?.split(' ')[0] || '';
  const greet = firstName ? `${firstName}, ` : '';
  const msgLower = (message || '').toLowerCase();

  if (msgLower.includes('buy') || msgLower.includes('property') || msgLower.includes('apartment') || msgLower.includes('villa') || msgLower.includes('bhk')) {
    return `${greet}thank you for your interest. Let me have our team reach out to you with the best options available.`;
  }
  if (msgLower.includes('meet') || msgLower.includes('meeting') || msgLower.includes('call') || msgLower.includes('schedule')) {
    return `${greet}let me check my schedule and revert with available slots.`;
  }
  if (msgLower.includes('price') || msgLower.includes('cost') || msgLower.includes('rate')) {
    return `${greet}let me get you the latest pricing details and revert shortly.`;
  }
  return `${greet}received your message. Will revert shortly.`;
}

// ─── AI Brief for VVIP contacts ───────────────────────────────────────────────
export async function generateContactBrief(contact, recentMessages = [], apifyData = null) {
  const system = `You are a chief of staff briefing the MD before a WhatsApp conversation.
Write a concise intelligence brief in plain prose — no bullet points, no markdown, no bold text.
Max 100 words. Cover: who they are, their likely intent, relationship context, and one key sensitivity.
Be direct — the MD needs this in 10 seconds.`;

  const history = recentMessages.slice(0, 5)
    .map(m => `${m.direction === 'incoming' ? 'THEM' : 'MD'}: ${m.body}`)
    .join('\n');

  const webSummary = apifyData?.length
    ? `Web search results: ${apifyData.map(r => r.title + ': ' + (r.description || '').slice(0, 80)).join(' | ')}`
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
    webSummary,
  ].filter(Boolean).join('\n');

  const text = await callGemini(system, `Contact:\n${ctx}\n\nWrite the brief:`, 200);
  return text || 'No additional context available for this contact.';
}

// ─── Apify web search (FIXED endpoint) ───────────────────────────────────────
export async function searchPersonApify(query) {
  if (!APIFY_TOKEN) return [];
  try {
    // Use Apify's Google Search Scraper — correct endpoint
    const res = await fetch(
      `https://api.apify.com/v2/acts/apify~google-search-scraper/runs?token=${APIFY_TOKEN}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          queries: query,
          maxPagesPerQuery: 1,
          resultsPerPage: 5,
          countryCode: 'ae',
          languageCode: 'en',
          mobileResults: false,
        })
      }
    );

    if (!res.ok) {
      console.error('Apify run failed:', res.status, await res.text());
      return [];
    }

    const run = await res.json();
    const runId = run?.data?.id;
    if (!runId) return [];

    // Poll for completion (max 30s)
    for (let i = 0; i < 6; i++) {
      await new Promise(r => setTimeout(r, 5000));
      const statusRes = await fetch(
        `https://api.apify.com/v2/actor-runs/${runId}?token=${APIFY_TOKEN}`
      );
      const statusData = await statusRes.json();
      const status = statusData?.data?.status;

      if (status === 'SUCCEEDED') {
        // Fetch results from dataset
        const datasetId = statusData?.data?.defaultDatasetId;
        const itemsRes = await fetch(
          `https://api.apify.com/v2/datasets/${datasetId}/items?token=${APIFY_TOKEN}&limit=5`
        );
        const items = await itemsRes.json();
        const results = items?.[0]?.organicResults || [];
        return results.slice(0, 4).map(r => ({
          title: r.title || '',
          description: r.description || r.snippet || '',
          url: r.url || '',
        }));
      }
      if (status === 'FAILED' || status === 'ABORTED') break;
    }
    return [];
  } catch (err) {
    console.error('Apify error:', err.message);
    return [];
  }
}
