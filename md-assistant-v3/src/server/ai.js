const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-2.5-flash';

if (!GEMINI_API_KEY) {
  console.warn('⚠️  GEMINI_API_KEY not set — replies will use fallback text.');
}

async function callGemini(system, prompt, maxTokens = 300) {
  if (!GEMINI_API_KEY) return null;
  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_API_KEY}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.6, maxOutputTokens: maxTokens, topP: 0.9 }
      })
    });
    if (!res.ok) {
      const txt = await res.text();
      console.error('Gemini HTTP', res.status, txt);
      return null;
    }
    const json = await res.json();
    return json?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || null;
  } catch (err) {
    console.error('Gemini error:', err.message);
    return null;
  }
}

// ─── Generate a WhatsApp reply draft ─────────────────────────────────────────
export async function generateReply(contact, incomingMessage) {
  const system = `You draft brief, professional WhatsApp replies on behalf of the MD (Managing Director).
Tone: warm, concise, business-appropriate.
Length: 1-3 sentences max. No emojis unless the incoming message has them.
Never commit to specific dates without saying "let me confirm and revert".
Output ONLY the reply text — no preamble, no quotes, no labels.`;

  const ctx = [
    `Sender: ${contact.name || 'Unknown'}`,
    contact.designation && `Role: ${contact.designation}`,
    contact.company && `Company: ${contact.company}`,
    contact.region && `Region: ${contact.region}`,
    contact.tag && `Importance tier: ${contact.tag}`,
    contact.preferred_form && `Address them as: ${contact.preferred_form}`,
    contact.bio && `Background: ${contact.bio}`,
    contact.notes && `Notes: ${contact.notes}`,
  ].filter(Boolean).join('\n');

  const prompt = `${ctx}\n\nIncoming message:\n"${incomingMessage}"\n\nDraft the MD's reply:`;

  const text = await callGemini(system, prompt, 200);
  return text || 'Thanks for reaching out — I will get back to you shortly.';
}

// ─── Generate contact context / conversation brief for VVIP ──────────────────
// Called when EA enriches a contact profile. Returns a brief the MD can read
// before replying — who they are, what they care about, suggested talking points.
export async function generateContactContext(contact, recentMessages = []) {
  const system = `You are a chief of staff briefing the Managing Director before a conversation.
Write a concise intelligence brief about this contact.
Include: who they are, their relationship to the MD, what they typically discuss,
suggested talking points, and any sensitivities to be aware of.
Format: short paragraphs, no bullet points, max 150 words.
Tone: professional, direct.`;

  const msgHistory = recentMessages
    .slice(0, 5)
    .map(m => `[${m.direction}] ${m.body}`)
    .join('\n');

  const ctx = [
    `Name: ${contact.name || 'Unknown'}`,
    contact.designation && `Role: ${contact.designation}`,
    contact.company && `Company: ${contact.company}`,
    contact.region && `Region: ${contact.region}`,
    contact.tag && `Tier: ${contact.tag}`,
    contact.bio && `Bio: ${contact.bio}`,
    contact.notes && `Notes: ${contact.notes}`,
    contact.preferred_form && `Preferred address: ${contact.preferred_form}`,
    msgHistory && `\nRecent messages:\n${msgHistory}`,
  ].filter(Boolean).join('\n');

  const prompt = `Contact profile:\n${ctx}\n\nWrite the intelligence brief:`;

  const text = await callGemini(system, prompt, 300);
  return text || 'No additional context available for this contact.';
}
