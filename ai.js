// Talking to the user's own AI. The kind of key decides where requests go: Claude (Anthropic),
// ChatGPT (OpenAI) or Gemini (Google). Course material is sent only to that AI, never anywhere else.
const Anthropic = require("@anthropic-ai/sdk").default;

const PROVIDERS = { claude: { name: "Claude" }, chatgpt: { name: "ChatGPT" }, gemini: { name: "Gemini" } };

// Keys often get pasted with a stray space, line break or quotes around them.
const cleanKey = (key) => String(key || "").replace(/\s+/g, "").replace(/^["'`]+|["'`]+$/g, "");

// Which AI a key belongs to, from its prefix. Returns null for a key we don't recognize.
function detectProvider(key) {
  key = cleanKey(key);
  if (/^sk-ant-/.test(key)) return "claude";
  if (/^sk-/.test(key)) return "chatgpt";
  if (/^AIza/.test(key)) return "gemini";
  return null;
}

// Try each model in order and remember the first that works, so the app keeps working as
// providers rename and retire models. The "latest" aliases follow each provider's newest model.
const MODELS = {
  claude: ["claude-opus-5-5"],
  chatgpt: ["gpt-6.2-sol", "chat-latest"],
  gemini: ["gemini-flash-latest", "gemini-3.8-flash"],
};
const working = {};
const TIMEOUT = 240_000; // long generations (a 20-question exam, a podcast script) take a while

let cached = { key: "", client: null };
function claudeClient(key) {
  if (cached.key !== key) cached = { key, client: new Anthropic({ apiKey: key, timeout: TIMEOUT, maxRetries: 1 }) };
  return cached.client;
}

async function post(url, headers, body, signal) {
  const res = await fetch(url, {
    method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body),
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT)]) : AbortSignal.timeout(TIMEOUT),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error((json.error && json.error.message) || `HTTP ${res.status}`); e.status = res.status; throw e; }
  return json;
}

// messages: [{ role: "user" | "assistant", content: string }]
const CALL = {
  async claude(key, model, { system, messages, maxTokens, effort, signal }) {
    const res = await claudeClient(key).beta.messages.create({
      model, max_tokens: maxTokens,
      betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
      output_config: { effort },
      system, messages,
    }, { signal });
    if (res.stop_reason === "refusal") return null;
    return res.content.filter((b) => b.type === "text").map((b) => b.text).join("");
  },
  async chatgpt(key, model, { system, messages, maxTokens, signal }) {
    const res = await post("https://api.openai.com/v1/chat/completions", { Authorization: `Bearer ${key}` }, {
      model, max_completion_tokens: maxTokens, messages: [{ role: "system", content: system }, ...messages],
    }, signal);
    return (res.choices && res.choices[0] && res.choices[0].message && res.choices[0].message.content) || "";
  },
  async gemini(key, model, { system, messages, maxTokens, signal }) {
    const res = await post(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, { "x-goog-api-key": key }, {
      systemInstruction: { parts: [{ text: system }] },
      contents: messages.map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] })),
      generationConfig: { maxOutputTokens: maxTokens },
    }, signal);
    const c = res.candidates && res.candidates[0];
    return ((c && c.content && c.content.parts) || []).map((p) => p.text || "").join("");
  },
};

async function ask(key, { system, user, messages, maxTokens = 8000, effort = "medium", signal }) {
  const provider = detectProvider(key);
  if (!provider) throw new Error("unknown_key");
  messages = messages || [{ role: "user", content: user }];
  if (process.env.SB_MOCK_AI === "1") { await new Promise((r) => setTimeout(r, 600)); return require("./tools/mock-ai")({ system, messages }); }
  const models = working[provider] ? [working[provider]] : MODELS[provider];
  let lastErr;
  for (const model of models) {
    try {
      const text = await CALL[provider](key, model, { system, messages, maxTokens, effort, signal });
      working[provider] = model;
      return (text || "").trim();
    } catch (e) {
      lastErr = e;
      if (e.status !== 404 && e.status !== 400) throw e; // only a missing model is worth trying the next one
    }
  }
  throw lastErr;
}

// Ask for JSON and parse it, tolerating code fences or a sentence around the object.
async function askJSON(key, opts) {
  const text = await ask(key, { ...opts, system: opts.system + "\n\nReply with only valid JSON, no code fences, no commentary." });
  return parseJSON(text);
}
function parseJSON(text) {
  if (!text) throw new Error("empty_reply");
  const cleaned = text.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "").trim();
  try { return JSON.parse(cleaned); } catch {}
  const start = cleaned.search(/[[{]/);
  const end = Math.max(cleaned.lastIndexOf("}"), cleaned.lastIndexOf("]"));
  if (start >= 0 && end > start) return JSON.parse(cleaned.slice(start, end + 1));
  throw new Error("bad_json");
}

// Check a key without spending anything: listing the available models is free and needs no credit.
async function verifyKey(key, signal) {
  const provider = detectProvider(key);
  if (!provider) throw new Error("unknown_key");
  if (process.env.SB_MOCK_AI === "1") return provider;
  const req = {
    claude: ["https://api.anthropic.com/v1/models?limit=1", { "x-api-key": key, "anthropic-version": "2023-06-01" }],
    chatgpt: ["https://api.openai.com/v1/models", { Authorization: `Bearer ${key}` }],
    gemini: ["https://generativelanguage.googleapis.com/v1beta/models?pageSize=1", { "x-goog-api-key": key }],
  }[provider];
  const res = await fetch(req[0], { headers: req[1], signal: signal || AbortSignal.timeout(20_000) });
  if (!res.ok) {
    const json = await res.json().catch(() => ({}));
    const e = new Error((json.error && json.error.message) || `HTTP ${res.status}`); e.status = res.status;
    if (provider === "gemini" && res.status === 400) e.status = 401; // Gemini answers a bad key with 400
    throw e;
  }
  return provider;
}

// Turn provider errors into a sentence a student can act on.
function friendlyError(e) {
  const s = e && e.status;
  const msg = String((e && e.message) || e);
  if (msg === "unknown_key" || msg === "no_key") return "Add your AI key in Settings first.";
  if (s === 401 || s === 403) return "Your AI key was not accepted. Check it in Settings.";
  if (/credit balance|insufficient_quota|billing|quota/i.test(msg)) return "Your AI account has no credit left. Add credit or a payment method with your AI provider, then try again.";
  if (s === 429) return "Your AI account is rate limited or out of credit. Wait a minute or check your plan.";
  if (s >= 500) return "The AI service is having trouble right now. Try again in a moment.";
  if (/abort/i.test(msg)) return "Cancelled.";
  if (/timeout|fetch failed|network|ENOTFOUND/i.test(msg)) return "Couldn't reach the AI. Check your internet connection.";
  if (msg === "bad_json" || msg === "empty_reply") return "The AI's reply came back garbled. Try again.";
  return msg;
}

module.exports = { ask, verifyKey, cleanKey, askJSON, parseJSON, detectProvider, friendlyError, PROVIDERS };
