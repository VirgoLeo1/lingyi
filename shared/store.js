// 灵译 Lingual AI — config storage + translation cache
import { cloneDefaults, DEFAULT_CONFIG } from "./constants.js";

const KEY_CONFIG = "lingyi_config";
const KEY_CACHE = "lingyi_cache";
const KEY_SITE = "lingyi_sites";

export async function getConfig() {
  try {
    const { [KEY_CONFIG]: cfg } = await chrome.storage.local.get(KEY_CONFIG);
    return mergeDeep(cloneDefaults(), cfg || {});
  } catch (e) {
    return cloneDefaults();
  }
}

export async function setConfig(patch) {
  const cfg = await getConfig();
  const next = mergeDeep(cfg, patch || {});
  next.version = DEFAULT_CONFIG.version;
  await chrome.storage.local.set({ [KEY_CONFIG]: next });
  return next;
}

export async function getSitePrefs() {
  try {
    const { [KEY_SITE]: s } = await chrome.storage.local.get(KEY_SITE);
    return s || { mode: "black", sites: [] };
  } catch (e) {
    return { mode: "black", sites: [] };
  }
}

export async function setSitePrefs(prefs) {
  await chrome.storage.local.set({ [KEY_SITE]: prefs });
}

export function siteMatches(host, list) {
  if (!host || !list || !list.length) return false;
  return list.some((pattern) => {
    const p = String(pattern || "").trim().toLowerCase();
    if (!p) return false;
    if (p.startsWith("*.")) return host.endsWith(p.slice(1));
    return host === p || host.endsWith("." + p);
  });
}

export async function getCacheEntry(key) {
  const cfg = await getConfig();
  if (!cfg.cacheEnabled) return null;
  try {
    const { [KEY_CACHE]: cache } = await chrome.storage.local.get(KEY_CACHE);
    if (!cache || !cache[key]) return null;
    const entry = cache[key];
    if (Date.now() - entry.t > cfg.cacheTTL) {
      delete cache[key];
      await chrome.storage.local.set({ [KEY_CACHE]: cache });
      return null;
    }
    return entry.v;
  } catch (e) {
    return null;
  }
}

export async function getCacheEntries(keys) {
  const cfg = await getConfig();
  if (!cfg.cacheEnabled) return {};
  try {
    const { [KEY_CACHE]: cache } = await chrome.storage.local.get(KEY_CACHE);
    const out = {};
    const now = Date.now();
    for (const k of keys) {
      const e = cache && cache[k];
      if (!e) continue;
      if (now - e.t > cfg.cacheTTL) continue; // 过期视为未命中（由 setCacheEntries 自然覆盖）
      out[k] = e.v;
    }
    return out;
  } catch (e) {
    return {};
  }
}

export async function setCacheEntries(map) {
  try {
    const { [KEY_CACHE]: cache } = await chrome.storage.local.get(KEY_CACHE);
    const store = cache || {};
    const now = Date.now();
    for (const [k, v] of Object.entries(map)) store[k] = { v, t: now };
    const keys = Object.keys(store);
    if (keys.length > 6000) {
      keys.slice(0, keys.length - 6000).forEach((k) => delete store[k]);
    }
    await chrome.storage.local.set({ [KEY_CACHE]: store });
  } catch (e) { /* cache best-effort */ }
}

export async function clearCache() {
  await chrome.storage.local.remove(KEY_CACHE);
}

export function cacheKey(text, engine, targetLang, sourceLang) {
  // Riva 等按语言对翻译的引擎需要把源语言纳入缓存键
  const extra = sourceLang ? "::" + String(sourceLang).toLowerCase().replace(/_/g, "-") : "";
  return `${engine}::${targetLang}${extra}::${hashString(text)}`;
}

function hashString(s) {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h) ^ s.charCodeAt(i);
  return (h >>> 0).toString(36);
}

function mergeDeep(base, override) {
  if (!override) return base;
  if (Array.isArray(base)) return Array.isArray(override) ? override : base;
  if (typeof base === "object" && base) {
    const out = { ...base };
    for (const k of Object.keys(override)) {
      if (typeof base[k] === "object" && base[k] && !Array.isArray(base[k]) && override[k] && typeof override[k] === "object") {
        out[k] = mergeDeep(base[k], override[k]);
      } else if (override[k] !== undefined) {
        out[k] = override[k];
      }
    }
    return out;
  }
  return override === undefined ? base : override;
}

// ---- language helpers used by content scripts through messages ----

export function normalizeLang(code) {
  if (!code) return code;
  return code.toLowerCase().replace("_", "-");
}

export function scriptOf(text) {
  // count characters by unicode block, return dominant script
  const counts = { cjk: 0, latin: 0, cyrillic: 0, arabic: 0, thai: 0, devanagari: 0, korean: 0, kana: 0, other: 0 };
  for (const ch of String(text || "")) {
    const c = ch.codePointAt(0);
    if ((c >= 0x4e00 && c <= 0x9fff) || (c >= 0x3400 && c <= 0x4dbf) || (c >= 0xf900 && c <= 0xfaff)) counts.cjk++;
    else if ((c >= 0x3040 && c <= 0x30ff) || (c >= 0x31f0 && c <= 0x31ff)) counts.kana++;
    else if (c >= 0xac00 && c <= 0xd7af) counts.korean++;
    else if ((c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a) || (c >= 0xc0 && c <= 0x24f)) counts.latin++;
    else if (c >= 0x400 && c <= 0x4ff) counts.cyrillic++;
    else if (c >= 0x600 && c <= 0x6ff) counts.arabic++;
    else if (c >= 0xe00 && c <= 0xe7f) counts.thai++;
    else if (c >= 0x900 && c <= 0x97f) counts.devanagari++;
    else counts.other++;
  }
  let best = "other", max = 0;
  for (const [k, v] of Object.entries(counts)) {
    if (v > max) { max = v; best = k; }
  }
  return { script: best, total: String(text || "").length };
}

export function isTargetLangScript(text, targetLang) {
  const lang = normalizeLang(targetLang);
  const { script, total } = scriptOf(text);
  if (total === 0) return false;
  const latinTargets = ["en", "fr", "de", "es", "pt", "it", "nl", "pl", "sv", "da", "fi", "cs", "tr", "id", "ms", "vi"];
  if (lang === "zh-cn" || lang === "zh-tw" || lang === "zh") return script === "cjk";
  if (lang === "ja") return script === "kana" || script === "cjk";
  if (lang === "ko") return script === "korean";
  if (lang === "ru" || lang === "uk") return script === "cyrillic";
  if (lang === "ar") return script === "arabic";
  if (lang === "th") return script === "thai";
  if (lang === "hi") return script === "devanagari";
  if (latinTargets.includes(lang)) return script === "latin";
  return false;
}