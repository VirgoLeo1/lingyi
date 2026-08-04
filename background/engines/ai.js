// 灵译 Lingual AI — AI 批量翻译引擎：OpenAI 兼容 / Gemini / Claude / 自定义 / NVIDIA Riva
import { getConfig } from "../../shared/store.js";
import { AI_PRESETS_DEFAULT } from "../../shared/constants.js";

const AI_SYSTEM_PROMPT =
  "You are a professional translator. You receive a JSON array of strings. " +
  "Each string may contain newline characters (\\n). Translate each string into the target language. " +
  "Preserve \\n characters exactly — they are segment boundaries and must appear in the same positions in your output. " +
  "Return ONLY a JSON array of translated strings in the same order, with no extra text, no numbering, no markdown fences.";

export async function getPreset(presetId) {
  const cfg = await getConfig();
  const saved = (cfg.aiPresets && cfg.aiPresets[presetId]) || {};
  const def = AI_PRESETS_DEFAULT[presetId] || {};
  return { ...def, ...saved };
}

// ---------- NVIDIA Riva 特化 ----------
// Riva-Translate-4B-Instruct-v2 是 NMT 模型：system 必须是语言对标签（如 "en-zh-cn"），
// user 放单条原文；不支持 JSON 数组批量提示词。
// 语言对标签中的代号必须与官方支持列表完全一致，否则模型会忽略语言对，
// 输出错误语言或直接回显原文（表现为「目标语言不符」）。
const RIVA_MODEL_RE = /riva/i;

// v2 官方支持：英语 + 36 种语言（docs.api.nvidia.com/nim/reference/nvidia-riva-translate-4b-instruct-v2）
const RIVA_LANGS_V2 = [
  "en", "cs", "da", "de", "el", "es-es", "es-us", "fi", "fr", "hu", "it", "lt", "lv",
  "nl", "no", "pl", "pt-pt", "pt-br", "ro", "ru", "sk", "sv", "zh-cn", "zh-tw",
  "ja", "hi", "ko", "et", "sl", "bg", "uk", "hr", "ar", "vi", "tr", "id", "th"
];
// v1 / v1.1 只支持 12 种语言
const RIVA_LANGS_V1 = ["en", "de", "es-es", "es-us", "fr", "pt-br", "ru", "zh-cn", "zh-tw", "ja", "ko", "ar"];

// 常见写法 → 官方标签（未列出的写法若本身在支持列表内则原样保留）
const RIVA_ALIASES = {
  en: ["en", "en-us", "en-gb", "en-au", "en-ca", "en-in", "eng", "english"],
  "zh-cn": ["zh", "zh-cn", "zh-hans", "zh-hans-cn", "zh-sg", "zh-my", "cn", "chs", "cmn", "mandarin"],
  "zh-tw": ["zh-tw", "zh-hant", "zh-hant-tw", "zh-hk", "zh-mo", "cht"],
  "es-es": ["es", "es-es", "spa"],
  "es-us": ["es-us", "es-mx", "es-419"],
  "pt-br": ["pt", "pt-br", "por"],
  "pt-pt": ["pt-pt"],
  no: ["no", "nb", "nb-no", "nn", "nor"],
  he: ["he", "iw", "heb"]
};

const RIVA_LANG_LABELS = {
  en: "英语 en", cs: "捷克语 cs", da: "丹麦语 da", de: "德语 de", el: "希腊语 el",
  "es-es": "欧洲西班牙语 es-es", "es-us": "拉美西班牙语 es-us", fi: "芬兰语 fi", fr: "法语 fr",
  hu: "匈牙利语 hu", it: "意大利语 it", lt: "立陶宛语 lt", lv: "拉脱维亚语 lv", nl: "荷兰语 nl",
  no: "挪威语 no", pl: "波兰语 pl", "pt-pt": "欧洲葡萄牙语 pt-pt", "pt-br": "巴西葡萄牙语 pt-br",
  ro: "罗马尼亚语 ro", ru: "俄语 ru", sk: "斯洛伐克语 sk", sv: "瑞典语 sv",
  "zh-cn": "简体中文 zh-cn", "zh-tw": "繁体中文 zh-tw", ja: "日语 ja", hi: "印地语 hi",
  ko: "韩语 ko", et: "爱沙尼亚语 et", sl: "斯洛文尼亚语 sl", bg: "保加利亚语 bg",
  uk: "乌克兰语 uk", hr: "克罗地亚语 hr", ar: "阿拉伯语 ar", vi: "越南语 vi",
  tr: "土耳其语 tr", id: "印尼语 id", th: "泰语 th"
};

export function isRivaModel(model) {
  return RIVA_MODEL_RE.test(String(model || ""));
}

function isRivaPreset(preset) {
  return isRivaModel(preset && preset.model);
}

// v1 / v1.1 与 v2 支持的语言集不同；默认按 v2 处理
function rivaVersion(model) {
  return /v1(?:\.[01])?\b/i.test(String(model || "").replace(/instruct[-_\s]?/i, "")) ? "v1" : "v2";
}

export function rivaSupportedLangs(model) {
  return (rivaVersion(model) === "v1" ? RIVA_LANGS_V1 : RIVA_LANGS_V2).slice();
}

export function normalizeRivaLang(code, supported) {
  const set = supported || RIVA_LANGS_V2;
  let s = String(code || "").toLowerCase().replace(/_/g, "-").trim();
  if (!s) return "";
  for (const [canon, aliases] of Object.entries(RIVA_ALIASES)) {
    if (aliases.includes(s)) return set.includes(canon) ? canon : "";
  }
  return set.includes(s) ? s : "";
}

function rivaUnsupportedMsg(version, role, code, supported) {
  const list = supported.map((c) => RIVA_LANG_LABELS[c] || c).join("、");
  return "Riva(" + version + ") 不支持" + role + " “" + code + "”。" +
    (version === "v1" ? "v1.1" : "v2") + " 官方支持：" + list +
    "。请更换" + (role === "目标语言" ? "目标语言" : "页面源语言") + "或改用其他翻译引擎。";
}

// 字符脚本统计（Riva 源语言推断共用）
function scriptCounts(sample) {
  const counts = { cjk: 0, kana: 0, hangul: 0, latin: 0, cyrillic: 0, arabic: 0, thai: 0, devanagari: 0, hebrew: 0 };
  for (const ch of String(sample || "")) {
    const c = ch.codePointAt(0);
    if (c >= 0x4e00 && c <= 0x9fff) counts.cjk++;
    else if (c >= 0x3040 && c <= 0x30ff) counts.kana++;
    else if (c >= 0xac00 && c <= 0xd7af) counts.hangul++;
    else if ((c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a) || (c >= 0xc0 && c <= 0x24f)) counts.latin++;
    else if (c >= 0x400 && c <= 0x4ff) counts.cyrillic++;
    else if (c >= 0x600 && c <= 0x6ff) counts.arabic++;
    else if (c >= 0xe00 && c <= 0xe7f) counts.thai++;
    else if (c >= 0x900 && c <= 0x97f) counts.devanagari++;
    else if (c >= 0x5d0 && c <= 0x5ea) counts.hebrew++;
  }
  return counts;
}

// 依据字符脚本推断源语言。绝不会返回与目标语言相同的代号：
// 同语言内容返回 ""（无需翻译，Riva 不做 src==tgt 的“自翻译”）。
function detectSourceForText(text, fallback, supported, tgt) {
  const counts = scriptCounts(text);
  const total = counts.cjk + counts.kana + counts.hangul + counts.latin + counts.cyrillic +
    counts.arabic + counts.thai + counts.devanagari + counts.hebrew;
  const safe = (cand) => (cand && cand !== tgt && supported.includes(cand) ? cand : "");
  const fb = safe(fallback);
  // 短文本且没有明显脚本特征（假名/谚文/西里尔/阿拉伯等）时，优先信任页面语言
  const hasStrongScript = counts.kana > 0 || counts.hangul > 0 || counts.cyrillic > 0 ||
    counts.arabic > 0 || counts.thai > 0 || counts.devanagari > 0 || counts.hebrew > 0;
  if (total < 8 && !hasStrongScript && fb) return fb;
  const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
  switch (best) {
    case "kana": return safe("ja") || fb || "ja";
    case "hangul": return safe("ko") || fb || "ko";
    case "cyrillic": return fb || safe("ru") || "";
    case "arabic": return fb || safe("ar") || "";
    case "thai": return fb || safe("th") || "";
    case "devanagari": return fb || safe("hi") || "";
    case "hebrew": return fb || safe("he") || "";
    case "cjk": {
      // 含假名 → 日语（日语几乎必然出现假名，纯汉字才可能是中文）
      if (counts.kana > 0) return safe("ja") || fb || "ja";
      // 纯汉字：目标语言本身是中文时，视为同语言（跳过翻译，不做 zh-zh 自配对）；
      // 目标为其他语言时按简体中文处理（zh-cn→X 是 Riva 官方支持方向）
      if (tgt === "zh-cn" || tgt === "zh-tw") return "";
      if (supported.includes("zh-cn")) return "zh-cn";
      if (supported.includes("zh-tw")) return "zh-tw";
      return fb || "";
    }
    default: return fb || safe("en") || "";
  }
}

// 从文本内容推断源语言（Riva 需要 src-tgt 语言对）。当 <html lang> 缺失、与目标语言相同、
// 或与实际内容不符时（例如 X 界面设为中文、帖子却是英文），用字符脚本推断，
// 避免生成 xx-xx / 无效语言对导致译文语言错误。
function detectRivaSource(texts, fallback, supported, tgt) {
  const sample = String((texts || []).join("\n") || "").slice(0, 2000);
  const src = detectSourceForText(sample, fallback, supported, tgt);
  // 同语言（返回 ""）时给一个有效的非目标语言兜底，保证语言对始终合法
  if (!src) {
    const fb = safeFallback(fallback, supported, tgt);
    if (fb) return fb;
    return supported.find((c) => c !== tgt) || "en";
  }
  return src;
}

function safeFallback(fallback, supported, tgt) {
  const f = normalizeRivaLang(fallback, supported);
  return f && f !== tgt ? f : "";
}

// 生成 Riva 语言对标签；源/目标语言不在官方支持列表时抛出明确错误（不再静默生成无效标签）。
// 返回的 src 绝不会与 tgt 相同：同语言批次以 "en"（或第一个非目标语言）作缓存键占位，
// 真正的逐条语言对由 callRiva 按每条文本重新推断。
export function rivaPair(sourceLang, targetLang, model, texts) {
  const version = rivaVersion(model);
  const supported = rivaSupportedLangs(model);
  const tgt = normalizeRivaLang(targetLang, supported);
  if (!tgt) throw new Error(rivaUnsupportedMsg(version, "目标语言", targetLang, supported));
  const fallback = normalizeRivaLang(sourceLang, supported);
  let src = fallback;
  if (!src || src === tgt) {
    src = normalizeRivaLang(detectRivaSource(texts, src || "", supported, tgt), supported);
  }
  if (!src || src === tgt) {
    src = safeFallback(fallback, supported, tgt) || supported.find((c) => c !== tgt) || "";
  }
  if (!src) throw new Error(rivaUnsupportedMsg(version, "源语言", sourceLang || "（无法识别）", supported));
  return { version, src, tgt, pair: src + "-" + tgt, supported, fallback };
}

async function callRiva(texts, preset, targetLang, sourceLang, stream, onDelta) {
  const base = (preset.baseURL || "").replace(/\/+$/, "");
  const path = preset.path && preset.path.startsWith("/") ? preset.path : "/chat/completions";
  const url = base + path;
  const headers = {
    "Content-Type": "application/json",
    "Authorization": "Bearer " + preset.apiKey
  };
  if (preset.extraHeaders) {
    try {
      for (const [k, v] of Object.entries(JSON.parse(preset.extraHeaders))) headers[k] = String(v);
    } catch (e) { /* invalid extra headers ignored */ }
  }
  const { version, tgt, supported, fallback } = rivaPair(sourceLang, targetLang, preset.model, texts);

  async function translateOne(text, pair) {
    const body = {
      model: preset.model,
      messages: [
        { role: "system", content: pair },
        { role: "user", content: text }
      ]
    };
    if (stream) body.stream = true;
    const res = await fetch(url, { method: "POST", headers, body: JSON.stringify(body) });
    if (!res.ok) {
      let detail = "";
      try { detail = (await res.text()).slice(0, 300); } catch (e) { /* noop */ }
      throw new Error("Riva(" + version + " " + pair + ") HTTP " + res.status + " " + detail);
    }
    if (!stream) {
      const data = await res.json();
      const raw = (data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || "";
      return String(raw || "").trim();
    }
    // 流式：Riva 输出是纯译文文本，直接拼接 delta，不做 JSON 数组解析
    return String((await readRawSSE(res, onDelta)) || "").trim();
  }

  async function retryOne(text, pair) {
    let lastErr = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      try { return await translateOne(text, pair); } catch (e) { lastErr = e; if (attempt < 2) await sleep(300 * (attempt + 1)); }
    }
    throw new Error("Riva(" + version + " " + pair + ") 请求失败：" + ((lastErr && lastErr.message) || ""));
  }

  if (stream) {
    const t0 = String(texts[0] || "");
    if (!t0.trim()) return t0;
    const src = detectSourceForText(t0, fallback, supported, tgt);
    if (!src) return t0;
    return await translateOne(t0, src + "-" + tgt);
  }

  // 非流式批量：Riva 不支持 JSON 数组批量提示词，但支持文档级翻译——把同源语言的
  // 多条短文本用换行合并成一条请求（输出按行拆回），请求数从「每条一次」降到「每批一两次」，
  // 大幅缓解托管 NIM 免费档的速率限制（长页面翻译的关键瓶颈）。
  const results = new Array(texts.length);
  const groups = new Map(); // src -> [{ text, i }]
  for (let i = 0; i < texts.length; i++) {
    const t = String(texts[i] || "");
    if (!t.trim()) { results[i] = t; continue; }
    const src = detectSourceForText(t, fallback, supported, tgt);
    if (!src) { results[i] = t; continue; } // 同语言：原样返回，不发请求
    if (!groups.has(src)) groups.set(src, []);
    groups.get(src).push({ text: t, i });
  }
  const DOC_MAX_CHARS = 1400;
  const DOC_MAX_LINES = 12;
  for (const [src, items] of groups) {
    const pair = src + "-" + tgt;
    let doc = [], docLen = 0;
    async function flushDoc() {
      if (!doc.length) return;
      const joined = doc.map((d) => d.text).join("\n");
      // 文档请求整体失败（重试后）直接抛出，避免静默返回原文（保持「失败可见」）
      const out = await retryOne(joined, pair);
      const parts = String(out || "").split("\n");
      for (let k = 0; k < doc.length; k++) {
        const got = parts[k] !== undefined ? String(parts[k]).trim() : "";
        if (got) { results[doc[k].i] = got; continue; }
        // 输出行数不足/空行：该条逐条保底重译；仍失败则保留原文（文档主体已成功，不整体失败）
        try { results[doc[k].i] = await retryOne(doc[k].text, pair); } catch (e) { results[doc[k].i] = doc[k].text; }
      }
      doc = [];
      docLen = 0;
    }
    for (const it of items) {
      if (doc.length && (docLen + it.text.length > DOC_MAX_CHARS || doc.length >= DOC_MAX_LINES)) await flushDoc();
      doc.push(it);
      docLen += it.text.length;
    }
    await flushDoc();
  }
  const failed = results.reduce((n, r) => n + (r === null || r === undefined ? 1 : 0), 0);
  if (failed > 0) {
    throw new Error("Riva(" + version + " →" + tgt + ") 逐条翻译失败 " + failed + "/" + texts.length + " 条");
  }
  return results;
}

// 批量翻译一个 chunk，返回与输入等长的译文数组
export async function batchTranslate(texts, presetId, targetLang, sourceLang) {
  const preset = await getPreset(presetId);
  const input = texts.map((t) => String(t === undefined || t === null ? "" : t));
  if (!preset.apiKey) return input.map((s) => "[AI Key 未设置]");
  try {
    if (isRivaPreset(preset)) return await callRiva(input, preset, targetLang, sourceLang, false, null);
    if (preset.kind === "gemini") return await callGemini(input, preset, targetLang, false);
    if (preset.kind === "claude") return await callClaude(input, preset, targetLang, false);
    return await callOpenAI(input, preset, targetLang, false);
  } catch (e) {
    // 不再静默返回原文：把错误抛给上层显示，避免页面「不翻译且无提示」
    const m = String((e && e.message) || e);
    // Riva 语言对不支持等特定错误保持原文，便于用户看到具体原因
    if (m.indexOf("Riva(") === 0) throw e;
    throw new Error("AI 批量翻译失败：" + m);
  }
}

// 流式翻译单条文本，onDelta(partialText) 逐 token 回调
export async function streamTranslate(text, presetId, targetLang, onDelta, sourceLang) {
  const preset = await getPreset(presetId);
  const input = [String(text || "")];
  if (!preset.apiKey) {
    onDelta && onDelta("[AI Key 未设置]");
    return "[AI Key 未设置]";
  }
  try {
    if (isRivaPreset(preset)) {
      const out = await callRiva(input, preset, targetLang, sourceLang, true, onDelta);
      return String(out || text);
    }
    if (preset.kind === "gemini") {
      const out = await callGemini(input, preset, targetLang, true, onDelta);
      return (out && out[0]) || text;
    }
    if (preset.kind === "claude") {
      const out = await callClaude(input, preset, targetLang, true, onDelta);
      return (out && out[0]) || text;
    }
    const out = await callOpenAI(input, preset, targetLang, true, onDelta);
    return (out && out[0]) || text;
  } catch (e) {
    const m = String((e && e.message) || e);
    if (m.indexOf("Riva(") === 0) throw e;
    throw new Error("AI 流式翻译失败：" + m);
  }
}
async function callOpenAI(texts, preset, targetLang, stream, onDelta) {
  const base = (preset.baseURL || "").replace(/\/+$/, "");
  const path = preset.path && preset.path.startsWith("/") ? preset.path : "/chat/completions";
  const url = base + path;
  const headers = {
    "Content-Type": "application/json",
    "Authorization": "Bearer " + preset.apiKey
  };
  if (preset.extraHeaders) {
    try {
      for (const [k, v] of Object.entries(JSON.parse(preset.extraHeaders))) headers[k] = String(v);
    } catch (e) { /* invalid extra headers ignored */ }
  }
  const body = {
    model: preset.model,
    messages: [
      { role: "system", content: AI_SYSTEM_PROMPT },
      { role: "user", content: "Target language: " + targetLang + "\n" + JSON.stringify(texts) }
    ],
    temperature: preset.temperature || 0
  };
  if (stream) body.stream = true;

  const res = await fetch(url, { method: "POST", headers, body: JSON.stringify(body) });
  if (!res.ok) {
    let detail = "";
    try { detail = (await res.text()).slice(0, 300); } catch (e) { /* noop */ }
    throw new Error("OpenAI HTTP " + res.status + " " + detail);
  }
  if (!stream) {
    const data = await res.json();
    const raw = (data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || "";
    return extractArray(raw, texts.length);
  }
  return await readSSE(res, texts.length, onDelta);
}

async function callGemini(texts, preset, targetLang, stream, onDelta) {
  const base = (preset.baseURL || "").replace(/\/+$/, "");
  const model = preset.model || "gemini-2.0-flash";
  const url = base + "/models/" + encodeURIComponent(model) + ":generateContent?key=" + encodeURIComponent(preset.apiKey) + (stream ? "&alt=sse" : "");
  const prompt = AI_SYSTEM_PROMPT + "\nTarget language: " + targetLang + "\n" + JSON.stringify(texts);
  const body = {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: { temperature: preset.temperature || 0 }
  };
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  if (!res.ok) throw new Error("Gemini HTTP " + res.status);
  if (!stream) {
    const data = await res.json();
    const raw = (data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts && data.candidates[0].content.parts.map((p) => p.text || "").join("")) || "";
    return extractArray(raw, texts.length);
  }
  // Gemini SSE: events contain data JSON with candidates[0].content.parts[0].text
  const raw = await readRawSSE(res, onDelta);
  return extractArray(raw, texts.length);
}

async function callClaude(texts, preset, targetLang, stream, onDelta) {
  const base = (preset.baseURL || "").replace(/\/+$/, "");
  const url = base.includes("/v1") || preset.baseURL.includes("/v1") ? base + "/messages" : base + "/v1/messages";
  const body = {
    model: preset.model,
    max_tokens: 4096,
    system: AI_SYSTEM_PROMPT,
    messages: [{ role: "user", content: "Target language: " + targetLang + "\n" + JSON.stringify(texts) }],
    temperature: preset.temperature || 0
  };
  if (stream) body.stream = true;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": preset.apiKey,
      "anthropic-version": "2023-06-01"
    },
    body: JSON.stringify(body)
  });
  if (!res.ok) throw new Error("Claude HTTP " + res.status);
  if (!stream) {
    const data = await res.json();
    const raw = (data.content && data.content[0] && data.content[0].text) || "";
    return extractArray(raw, texts.length);
  }
  // Claude SSE: content_block_delta events with delta.text
  let collected = "";
  const raw = await readRawSSE(res, (t) => { collected += t; onDelta && onDelta(collected); }, "claude");
  return extractArray(raw, texts.length);
}

async function readRawSSE(res, onDelta, flavor) {
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let collected = "";
  let pending = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx;
    while ((idx = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, idx).trim();
      buffer = buffer.slice(idx + 1);
      if (!line) continue;
      if (line.startsWith("data:")) {
        const payload = line.slice(5).trim();
        if (payload === "[DONE]") continue;
        let chunk = "";
        try {
          const j = JSON.parse(payload);
          if (flavor === "claude") {
            if (j.type === "content_block_delta" && j.delta && typeof j.delta.text === "string") chunk = j.delta.text;
          } else {
            const delta = j.choices && j.choices[0] && j.choices[0].delta;
            if (delta && typeof delta.content === "string") chunk = delta.content;
            else if (delta && delta.parts && delta.parts[0]) chunk = delta.parts[0];
            else if (j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts && j.candidates[0].content.parts[0]) chunk = j.candidates[0].content.parts[0].text || "";
          }
        } catch (e) { /* partial JSON line */ }
        if (chunk) {
          pending += chunk;
          if (pending.length >= 8 || /[\n"]/.test(chunk)) {
            collected += pending;
            pending = "";
            onDelta && onDelta(collected);
          }
        }
      }
    }
  }
  collected += pending;
  return collected;
}

async function readSSE(res, expectedLen, onDelta) {
  const raw = await readRawSSE(res, onDelta);
  return extractArray(raw, expectedLen);
}

function extractArray(raw, expectedLen) {
  let s = String(raw || "").trim();
  s = s.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    const arr = JSON.parse(s);
    if (Array.isArray(arr)) {
      const out = [];
      for (let i = 0; i < expectedLen; i++) out.push(arr[i] === undefined ? "" : String(arr[i]));
      return out;
    }
  } catch (e) { /* fall through */ }
  const lines = s.split("\n").filter(Boolean);
  const out = [];
  for (let i = 0; i < expectedLen; i++) out.push(lines[i] !== undefined ? lines[i] : "");
  return out;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}
