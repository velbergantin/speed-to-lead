// ---- Shared helpers. tools/build_n8n_workflows.py pastes this block at the top of every LLM Code node. ----
// Gemini (native generateContent API) is the main LLM; Groq (OpenAI-compatible API) is the fallback.

function geminiBody(system, user, maxTokens, extraParts) {
  return {
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: 'user', parts: [{ text: user }].concat(extraParts || []) }],
    generationConfig: { responseMimeType: 'application/json', temperature: 0.2, maxOutputTokens: maxTokens },
  };
}

function groqBody(model, system, user, maxTokens) {
  return {
    model,
    temperature: 0.2,
    max_tokens: maxTokens,
    response_format: { type: 'json_object' },
    messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
  };
}

function schemaInstruction(schema) {
  return '\n\nReply with one JSON object only, matching this JSON Schema exactly:\n' + JSON.stringify(schema);
}

// Returns { text, provider } on success or { error } on any failure, for both Gemini and Groq responses.
function readLLM(r) {
  if (!r) return { error: 'empty response' };
  if (r.error) {
    const raw = typeof r.error === 'string' ? r.error : JSON.stringify(r.error);
    const code = (raw.match(/\b(4\d\d|5\d\d)\b/) || [])[1]; // HTTP status inside the error text
    const known = { '429': 'rate limit (429)', '500': 'server error (500)', '503': 'model busy (503)', '401': 'bad API key (401)', '403': 'API key not allowed (403)', '400': 'bad request (400)' };
    return { error: known[code] || raw.replace(/\s+/g, ' ').slice(0, 160) };
  }
  if (r.promptFeedback && r.promptFeedback.blockReason && !r.candidates) return { error: 'gemini blocked: ' + r.promptFeedback.blockReason };
  if (Array.isArray(r.candidates)) {
    const c = r.candidates[0] || {};
    if (c.finishReason && c.finishReason !== 'STOP') return { error: 'gemini finishReason ' + c.finishReason };
    const text = ((c.content && c.content.parts) || []).filter(p => !p.thought && p.text).map(p => p.text).join('');
    return text ? { text, provider: 'gemini' } : { error: 'gemini returned no text' };
  }
  if (Array.isArray(r.choices)) {
    const ch = r.choices[0] || {};
    if (ch.finish_reason === 'length') return { error: 'groq hit max_tokens' };
    const text = ch.message && ch.message.content;
    return text ? { text, provider: 'groq' } : { error: 'groq returned no text' };
  }
  return { error: 'unknown response shape' };
}

function parseJSON(text) {
  return JSON.parse(String(text).trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim());
}

const qualificationSchema = {
  type: 'object',
  required: ['tier', 'score', 'summary', 'intent', 'reply_subject', 'reply_body', 'next_step'],
  properties: {
    tier: { type: 'string', enum: ['hot', 'warm', 'cold'] },
    score: { type: 'integer', minimum: 0, maximum: 100 },
    summary: { type: 'string' },
    intent: { type: 'string' },
    reply_subject: { type: 'string' },
    reply_body: { type: 'string' },
    next_step: { type: 'string' },
  },
};

function readQualification(response) {
  const res = readLLM(response);
  if (res.error) return res;

  let qualification;
  try {
    qualification = res.provider === 'gemini' ? JSON.parse(res.text) : parseJSON(res.text);
  } catch {
    return { error: 'invalid qualification JSON' };
  }
  if (!qualification || typeof qualification !== 'object' || Array.isArray(qualification)) {
    return { error: 'qualification must be a JSON object' };
  }

  for (const field of qualificationSchema.required) {
    if (!Object.hasOwn(qualification, field)) return { error: `missing qualification field: ${field}` };
    const value = qualification[field];
    const spec = qualificationSchema.properties[field];
    const valid = spec.type === 'integer'
      ? Number.isInteger(value) && value >= spec.minimum && value <= spec.maximum
      : typeof value === 'string' && (!spec.enum || spec.enum.includes(value));
    if (!valid) return { error: `invalid qualification field: ${field}` };
  }
  return { qualification };
}

function asArray(v) {
  if (Array.isArray(v)) return v.map(String);
  return v == null || v === '' ? [] : [String(v)];
}

function hash(s) {
  let h = 5381;
  for (const c of String(s)) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0;
  return 'h' + h.toString(36);
}

function jobId(url, fallback) {
  const m = String(url || '').match(/~0?[0-9a-z]{10,}/i);
  return m ? m[0].toLowerCase() : hash(String(fallback || '').toLowerCase().trim());
}

// Pairs an output item with the item the Build node made for it, even after the Groq fallback branch.
function buildItem(nodeName, i) {
  try { return $(nodeName).itemMatching(i).json; } catch (e) { const all = $(nodeName).all(); return all[i] ? all[i].json : {}; }
}
// ---- end shared helpers ----
