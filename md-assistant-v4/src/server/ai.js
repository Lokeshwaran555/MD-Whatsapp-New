const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
const APIFY_TOKEN = process.env.APIFY_TOKEN || 'apify_api_dqUA4cpOCpLFrSpA4m8xkYEsCVvedz1iWBhT';

if (!GEMINI_API_KEY) console.warn('⚠️  GEMINI_API_KEY not set');

async function callGemini(system, prompt, maxTokens = 300) {
  if (!GEMINI_API_KEY) return null;
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_API_KEY}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.5, maxOutputTokens: maxTokens, topP: 0.85 }
        })
      }
    );
    if (!res.ok) { console.error('Gemini', res.status, await res.text()); return null; }
    const json = await res.json();
    return json?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || null;
  } catch (err) {
    console.error('Gemini error:', err.message);
    return null;
  }
}

// ─── MD-LEVEL reply generation ────────────────────────────────────────────────
// Tuned for Francis Alfred, MD of Sobha Realty Dubai:
// - Direct, warm, never over-explains
// - Relationship-aware, respects hierarchy
// - Always moves things forward, never vague
// - Gulf business culture — respectful, personal touch
export async function generateReply(contact, incomingMessage, previousMessages = []) {
  const system = `You are drafting WhatsApp replies for the Managing Director of a premium real estate company in Dubai.

The MD's communication style:
- Warm but direct. Never says "I hope this message finds you well."
- Uses first names. Builds rapport with one personal touch before business.
- Never over-commits. Uses "let me check and revert" instead of vague promises.
- Short — 1 to 3 sentences max. WhatsApp, not email.
- Ends with a clear next step or question to move things forward.
- Gulf business culture: respectful, uses "Sir/Ma'am" only for very senior people.
- Never uses emojis unless the sender used them first.
- Never starts with "I" — varies sentence openings.
- Does NOT say "Certainly!", "Absolutely!", "Of course!" — too subservient.

Output ONLY the reply text. No preamble, no quotes, no labels, no markdown.`;

  const history = previousMessages.slice(-4).map(m =>
    `${m.direction === 'incoming' ? 'THEM' : 'MD'}: ${m.body}`
  ).join('\n');

  const ctx = [
    `Contact: ${contact.name || 'Unknown'}`,
    contact.designation && `Role: ${contact.designation}`,
    contact.company && `Company: ${contact.company}`,
    contact.region && `Region: ${contact.region}`,
    contact.tag && `Priority: ${contact.tag}`,
    contact.preferred_form && `Address as: ${contact.preferred_form}`,
    contact.bio && `Background: ${contact.bio}`,
    contact.notes && `Private notes: ${contact.notes}`,
    history && `\nRecent exchange:\n${history}`,
  ].filter(Boolean).join('\n');

  const prompt = `${ctx}\n\nIncoming: "${incomingMessage}"\n\nDraft the MD's reply:`;
  const text = await callGemini(system, prompt, 150);
  return text || 'Will revert shortly.';
}

// ─── Generate 3 reply options (like Atrium) ───────────────────────────────────
export async function generateReplyOptions(contact, incomingMessage, previousMessages = []) {
  const system = `You draft 3 different WhatsApp reply options for an MD of a Dubai real estate company.
Each option should be different in tone or approach:
Option 1: Warm and personal
Option 2: Direct and business-focused  
Option 3: Brief acknowledgment with a clear next step

Rules for all options:
- 1-3 sentences max
- No emojis unless sender used them
- No "Certainly/Absolutely/Of course"
- No starting with "I"
- Gulf business culture — respectful but confident

Output as JSON array with exactly 3 strings. No markdown, no preamble. Example:
["Reply option 1 text", "Reply option 2 text", "Reply option 3 text"]`;

  const history = previousMessages.slice(-3).map(m =>
    `${m.direction === 'incoming' ? 'THEM' : 'MD'}: ${m.body}`
  ).join('\n');

  const ctx = [
    `Contact: ${contact.name || 'Unknown'}`,
    contact.designation && `Role: ${contact.designation}`,
    contact.company && `Company: ${contact.company}`,
    contact.tag && `Priority: ${contact.tag}`,
    contact.bio && `Bio: ${contact.bio}`,
    contact.notes && `Notes: ${contact.notes}`,
    history && `Recent exchange:\n${history}`,
  ].filter(Boolean).join('\n');

  const prompt = `${ctx}\n\nIncoming: "${incomingMessage}"\n\nGenerate 3 reply options as JSON array:`;
  const text = await callGemini(system, prompt, 400);

  try {
    const cleaned = text?.replace(/```json|```/g, '').trim();
    const parsed = JSON.parse(cleaned);
    if (Array.isArray(parsed) && parsed.length === 3) return parsed;
  } catch {}

  // Fallback: single option
  const single = await generateReply(contact, incomingMessage, previousMessages);
  return [single, single, single];
}

// ─── AI Intelligence Brief ────────────────────────────────────────────────────
export async function generateContactBrief(contact, recentMessages = [], apifyData = null) {
  const system = `You are a chief of staff briefing the MD before a conversation.
Write a concise intelligence brief — plain prose, no bullet points, no markdown formatting.
Max 120 words. Cover: who they are, relationship context, what they typically want, sensitivities.
Be direct. The MD needs this in 10 seconds before replying.`;

  const history = recentMessages.slice(0, 5).map(m =>
    `${m.direction === 'incoming' ? 'THEM' : 'MD'}: ${m.body}`
  ).join('\n');

  const webData = apifyData ? `\nWeb/LinkedIn data:\n${JSON.stringify(apifyData).slice(0, 500)}` : '';

  const ctx = [
    `Name: ${contact.name}`,
    contact.designation && `Role: ${contact.designation}`,
    contact.company && `Company: ${contact.company}`,
    contact.region && `Region: ${contact.region}`,
    contact.tag && `Tier: ${contact.tag}`,
    contact.bio && `Bio: ${contact.bio}`,
    contact.notes && `Notes: ${contact.notes}`,
    history && `Recent messages:\n${history}`,
    webData,
  ].filter(Boolean).join('\n');

  const text = await callGemini(system, `Contact:\n${ctx}\n\nWrite the brief:`, 250);
  return text || 'No additional context available.';
}

// ─── Apify web search for contact enrichment ─────────────────────────────────
export async function searchPersonApify(query) {
  try {
    // Use Apify's Google Search actor
    const runRes = await fetch(
      `https://api.apify.com/v2/acts/apify~google-search-scraper/run-sync-get-dataset-items?token=${APIFY_TOKEN}&timeout=30`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          queries: query,
          maxPagesPerQuery: 1,
          resultsPerPage: 5,
          countryCode: 'ae',
          languageCode: 'en',
        })
      }
    );
    if (!runRes.ok) {
      console.error('Apify error:', runRes.status);
      return null;
    }
    const data = await runRes.json();
    // Extract organic results
    const results = data?.[0]?.organicResults || [];
    return results.slice(0, 4).map(r => ({
      title: r.title,
      description: r.description,
      url: r.url,
    }));
  } catch (err) {
    console.error('Apify search failed:', err.message);
    return null;
  }
}
