const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-2.5-flash';

if (!GEMINI_API_KEY) {
  console.warn('⚠️  GEMINI_API_KEY not set — replies will use fallback text.');
}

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
    contact.tag && `Importance tier: ${contact.tag}`,
    contact.bio && `Notes: ${contact.bio}`
  ].filter(Boolean).join('\n');

  const prompt = `${ctx}\n\nIncoming message:\n"${incomingMessage}"\n\nDraft the MD's reply:`;

  if (!GEMINI_API_KEY) {
    return 'Thanks for reaching out — I will get back to you shortly.';
  }

  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_API_KEY}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.6, maxOutputTokens: 200, topP: 0.9 }
      })
    });
    if (!res.ok) {
      const txt = await res.text();
      console.error('Gemini HTTP', res.status, txt);
      throw new Error(`Gemini ${res.status}`);
    }
    const json = await res.json();
    const text = json?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    return text || 'Thanks for the message — I will revert shortly.';
  } catch (err) {
    console.error('Gemini error:', err.message);
    return 'Thanks for reaching out — I will get back to you shortly.';
  }
}
