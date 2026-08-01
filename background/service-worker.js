// 灵译 Lingual AI — background service worker
import { getConfig, setConfig, getCacheEntries, setCacheEntries, cacheKey, clearCache, siteMatches } from "../shared/store.js";
import { LANGUAGES, FREE_ENGINES } from "../shared/constants.js";
import * as googleEngine from "./engines/google.js";
import * as msEngine from "./engines/microsoft.js";
import * as aiEngine from "./engines/ai.js";
import * as visionEngine from "./engines/vision.js";
import { runPool } from "./queue.js";
import { runOCR } from "./ocr.js";

function langLabel(code) {
  const found = LANGUAGES.find((l) => l.code === code);
  return found ? found.label : code;
}

function toEngineLang(code, engine) {
  if (engine === "microsoft") {
    if (code === "zh-CN") return "zh-Hans";
    if (code === "zh-TW") return "zh-Hant";
  }
  return code;
}

async function translateTexts(texts, targetLang, engine, opts) {
  const cfg = await getConfig();
  const opts2 = opts || {};
  let tl = targetLang || cfg.targetLang || "zh-CN";
  const isFree = FREE_ENGINES.includes(engine);
  let srcLang = opts2.srcLang || "";

  // Riva 需要官方的「源语言-目标语言」语言对标签：先做语言对校验与归一化，
  // 并用规范化代号参与缓存键，避免旧错误标签（如 en-us-zh-cn）的缓存继续生效；
  // 语言对不受支持时直接抛出明确错误，而不是静默回退原文。
  if (!isFree) {
    const presetId = engine.startsWith("ai:") ? engine.slice(3) : engine;
    try {
      const preset = await aiEngine.getPreset(presetId);
      if (aiEngine.isRivaModel(preset.model)) {
        const pp = aiEngine.rivaPair(srcLang, tl, preset.model, texts);
        tl = pp.tgt;
        srcLang = pp.src;
      }
    } catch (e) {
      const m = String((e && e.message) || e);
      throw new Error(m.indexOf("Riva(") === 0 ? m : "AI 翻译失败：" + m);
    }
  }

  const indexed = [];
  const unique = new Map();
  texts.forEach((t, i) => {
    const s = String(t === undefined || t === null ? "" : t);
    indexed.push({ i, src: s });
    if (s && s.trim()) {
      if (!unique.has(s)) unique.set(s, []);
      unique.get(s).push(i);
    }
  });

  const dstByIndex = new Map();
  const cacheMisses = [];

  // 批量读缓存：一次 storage 读取覆盖本批全部文本（避免逐条整包读取拖慢批量翻译）
  const ckByText = new Map();
  for (const s of unique.keys()) ckByText.set(s, cacheKey(s, engine, tl, isFree ? "" : srcLang));
  const cachedMap = await getCacheEntries(Array.from(ckByText.values()));

  for (const [s, idxs] of unique) {
    const ck = ckByText.get(s);
    const cached = cachedMap[ck];
    if (cached !== undefined) {
      for (const i of idxs) dstByIndex.set(i, cached);
    } else {
      cacheMisses.push({ s, idxs, ck });
    }
  }

  const missResults = new Array(cacheMisses.length);
  if (cacheMisses.length) {
    if (isFree) {
      const freeResults = await runPool(cacheMisses, cfg.concurrency || 4, async (item) => {
        const r = engine === "google"
          ? await googleEngine.translateOne(item.s, toEngineLang(tl, "google"))
          : await msEngine.translateOne(item.s, toEngineLang(tl, "microsoft"));
        return { src: item.s, dst: r.text, srcLang: r.srcLang };
      });
      for (let k = 0; k < cacheMisses.length; k++) missResults[k] = freeResults[k] || null;
      const cacheMap = {};
      missResults.forEach((r, k) => {
        if (cacheMisses[k] && r && r.dst !== cacheMisses[k].s) cacheMap[cacheMisses[k].ck] = r.dst;
      });
      await setCacheEntries(cacheMap);
    } else {
      // AI 引擎：逐批容错，单个批次失败不拖跨整页；
      // 只缓存成功结果，避免失败时的「原文即译文」被永久缓存
      const chunks = chunkBy(cacheMisses, cfg.batchSize || 20, cfg.maxBatchChars || 3000);
      let mi = 0;
      let done = 0;
      let failed = 0;
      let lastErr = "";
      for (const chunk of chunks) {
        const presetId = engine.startsWith("ai:") ? engine.slice(3) : engine;
        let raw = null;
        try {
          raw = await aiEngine.batchTranslate(chunk.map((c) => c.s), presetId, tl, srcLang);
        } catch (e) {
          failed++;
          lastErr = (e && e.message) || String(e);
          console.warn("lingyi chunk failed:", lastErr);
        }
        const ok = Array.isArray(raw) && raw.length === chunk.length;
        const cacheMap = {};
        for (let k = 0; k < chunk.length; k++) {
          const dst = ok ? raw[k] : chunk[k].s;
          missResults[mi + k] = { src: chunk[k].s, dst: dst === undefined || dst === null ? chunk[k].s : dst, srcLang: "" };
          if (ok && chunk[k].ck) cacheMap[chunk[k].ck] = missResults[mi + k].dst;
        }
        if (ok) await setCacheEntries(cacheMap);
        mi += chunk.length;
        done += chunk.length;
        if (opts2.onProgress) opts2.onProgress(done, cacheMisses.length);
        if (cfg.streamDelay) await sleep(cfg.streamDelay);
      }
      if (failed > 0 && opts2.onError) opts2.onError(new Error(lastErr || "部分批次翻译失败"));
    }
  }

  for (let k = 0; k < cacheMisses.length; k++) {
    const r = missResults[k] || { dst: cacheMisses[k].s, srcLang: "" };
    for (const i of cacheMisses[k].idxs) {
      dstByIndex.set(i, r.dst);
      if (r.srcLang) dstByIndex.set("srcLang:" + i, r.srcLang);
    }
  }

  return indexed.map((it) => ({
    src: it.src,
    dst: dstByIndex.get(it.i) !== undefined ? dstByIndex.get(it.i) : it.src,
    srcLang: dstByIndex.get("srcLang:" + it.i) || ""
  }));
}

function chunkBy(items, size, maxChars) {
  const out = [];
  let cur = [];
  let chars = 0;
  for (const it of items) {
    const len = String(it.s || "").length;
    if (cur.length && (cur.length >= size || chars + len > maxChars)) {
      out.push(cur);
      cur = [];
      chars = 0;
    }
    cur.push(it);
    chars += len;
  }
  if (cur.length) out.push(cur);
  return out;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function fetchAsDataURL(url, opts) {
  if (String(url).startsWith("data:")) return url;
  const init = {};
  // 部分站点（如 X 广告图）校验 Referer，带上页面地址可提高成功率
  if (opts && opts.referrer) init.referrer = opts.referrer;
  const res = await fetch(url, init);
  if (!res.ok) throw new Error("图片下载失败 HTTP " + res.status);
  const buf = await res.arrayBuffer();
  const type = (res.headers.get("content-type") || "image/png").split(";")[0];
  return "data:" + type + ";base64," + arrayBufferToBase64(buf);
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function handle(msg, sender) {
  switch (msg.type) {
    case "get-config":
      return { ok: true, config: await getConfig() };

    case "set-config": {
      const cfg = await setConfig(msg.config || {});
      notifyTabs({ type: "config-updated", config: cfg });
      return { ok: true, config: cfg };
    }

    case "auto-check": {
      const cfg = await getConfig();
      const host = msg.host || "";
      const always = siteMatches(host, cfg.siteAlways);
      const never = siteMatches(host, cfg.siteNever);
      // 插件开启时自动翻译所有页面；站点偏好可覆盖
      let auto = cfg.autoTranslateAll !== false || !!cfg.autoTranslate;
      if (always) auto = true;
      if (never) auto = false;
      return { ok: true, auto, targetLang: cfg.targetLang, always, never };
    }

    case "translate-text": {
      const cfg = await getConfig();
      const tl = msg.targetLang || cfg.targetLang;
      const engine = msg.engine || cfg.engine;
      const text = String(msg.text || "");
      if (msg.stream && !FREE_ENGINES.includes(engine) && cfg.streamEnabled) {
        const presetId = engine.startsWith("ai:") ? engine.slice(3) : engine;
        const tabId = sender && sender.tab && sender.tab.id;
        const reqId = msg.reqId || "t" + Date.now();
        const sendToTab = (type, payload) => {
          if (tabId !== undefined) chrome.tabs.sendMessage(tabId, { type, reqId, ...payload }).catch(() => {});
        };
        // 缓存直读：已译过的相同文本直接秒回，不再发请求
        let cachedText = null;
        let ck = "";
        try {
          const preset = await aiEngine.getPreset(presetId);
          let tlN = tl;
          let keySrc = "";
          if (aiEngine.isRivaModel(preset.model)) {
            const pp = aiEngine.rivaPair(msg.srcLang || "", tl, preset.model, [text]);
            tlN = pp.tgt;
            keySrc = pp.src;
          } else {
            keySrc = msg.srcLang || "";
          }
          ck = cacheKey(text, engine, tlN, keySrc);
          const cachedMap = await getCacheEntries([ck]);
          if (cachedMap[ck] !== undefined) cachedText = cachedMap[ck];
        } catch (e) { cachedText = null; }
        if (cachedText !== null && cachedText !== undefined) {
          sendToTab("lingyi-stream-delta", { text: cachedText });
          sendToTab("lingyi-stream-end", { text: cachedText });
          return { ok: true, streaming: true, reqId, cached: true };
        }
        aiEngine.streamTranslate(text, presetId, tl, (partial) => {
          sendToTab("lingyi-stream-delta", { text: partial });
        }, msg.srcLang || "").then((finalText) => {
          sendToTab("lingyi-stream-end", { text: finalText });
          // 流式结果写回共享缓存：重复出现的相同文本（含新标签页）直接秒回
          const ft = String(finalText || "");
          if (ck && ft && ft !== text && ft.indexOf("翻译失败") !== 0) {
            setCacheEntries({ [ck]: ft }).catch(function () {});
          }
        }).catch((e) => {
          sendToTab("lingyi-stream-end", { text: "翻译失败：" + String((e && e.message) || e) });
        });
        return { ok: true, streaming: true, reqId };
      }
      let err = "";
      const res = await translateTexts([text], tl, engine, { srcLang: msg.srcLang || "", onError: (e) => { err = String((e && e.message) || e); } });
      if (err) return { ok: false, error: err };
      return { ok: true, text: (res[0] && res[0].dst) || text, srcLang: (res[0] && res[0].srcLang) || "" };
    }

    case "translate-batch": {
      const cfg = await getConfig();
      const tl = msg.targetLang || cfg.targetLang;
      const engine = msg.engine || cfg.engine;
      const texts = Array.isArray(msg.texts) ? msg.texts : [];
      let warning = "";
      const res = await translateTexts(texts, tl, engine, { onProgress: msg.onProgress, srcLang: msg.srcLang || "", onError: (e) => { warning = String((e && e.message) || e); } });
      return { ok: true, items: res, warning };
    }

    case "image-translate": {
      const cfg = await getConfig();
      const mode = msg.mode || cfg.imageMode || "ocr";
      let dataUrl = msg.dataUrl;
      // 优先用真实图片 URL 在后台下载（绕过页面 canvas 跨域限制，如 X 广告图）
      const srcUrl = msg.srcUrl || msg.currentSrc || "";
      if (!dataUrl && srcUrl) {
        try {
          dataUrl = await fetchAsDataURL(srcUrl, { referrer: (sender && sender.tab && sender.tab.url) || "" });
        } catch (e) {
          console.warn("background fetch image failed:", e && e.message);
          dataUrl = "";
        }
      }
      if (!dataUrl) throw new Error("无法获取图片数据（站点禁止直接下载，可尝试右键图片翻译）");
      let blocks;
      if (mode === "multimodal") {
        const engine = (msg.engine && msg.engine.startsWith("ai:") ? msg.engine.slice(3) : msg.engine) || "openai";
        blocks = await visionEngine.translateImage(dataUrl, engine, msg.targetLang || cfg.targetLang || "zh-CN");
      } else {
        const lines = await runOCR(dataUrl, cfg.ocrLangs || "eng+chi_sim");
        if (!lines || !lines.length) {
          blocks = [{ text: "（未识别到文字）", x: 0, y: 0, w: 100, h: 10 }];
        } else {
          const texts = lines.map((l) => l.text);
          const items = await translateTexts(texts, msg.targetLang || cfg.targetLang || "zh-CN", msg.engine || cfg.engine, { srcLang: msg.srcLang || "" });
          const iw = Math.max(1, (lines[0] && lines[0].imgW) || 1);
          const ih = Math.max(1, (lines[0] && lines[0].imgH) || 1);
          blocks = lines.map((l, i) => ({
            text: (items[i] && items[i].dst) || l.text,
            x: (l.x / iw) * 100,
            y: (l.y / ih) * 100,
            w: (l.w / iw) * 100,
            h: (l.h / ih) * 100
          }));
        }
      }
      return { ok: true, blocks, mode };
    }

    case "ocr": {
      const cfg = await getConfig();
      const lines = await runOCR(msg.dataUrl, msg.langs || cfg.ocrLangs || "eng+chi_sim");
      return { ok: true, lines };
    }

    case "test-engine": {
      const presetId = msg.presetId || "openai";
      const preset = await aiEngine.getPreset(presetId);
      if (!preset.apiKey) return { ok: false, message: "未设置 API Key" };
      try {
        const out = await aiEngine.batchTranslate(["Hello"], presetId, "zh-CN", "en");
        return { ok: true, message: "连接成功：" + (out[0] || "") };
      } catch (e) {
        return { ok: false, message: "连接失败：" + e.message };
      }
    }

    case "clear-cache":
      await clearCache();
      return { ok: true };

    case "site-set": {
      const cfg = await getConfig();
      const host = msg.host || "";
      let always = (cfg.siteAlways || []).slice();
      let never = (cfg.siteNever || []).slice();
      if (msg.action === "always") {
        if (host && !always.includes(host)) always.push(host);
        never = never.filter((h) => h !== host);
      } else if (msg.action === "never") {
        if (host && !never.includes(host)) never.push(host);
        always = always.filter((h) => h !== host);
      } else if (msg.action === "remove") {
        always = always.filter((h) => h !== host);
        never = never.filter((h) => h !== host);
      }
      await setConfig({ siteAlways: always, siteNever: never });
      notifyTabs({ type: "config-updated", config: await getConfig() });
      return { ok: true, siteAlways: always, siteNever: never };
    }

    case "rebuild-menus":
      await rebuildMenus();
      return { ok: true };

    case "get-state": {
      const cfg = await getConfig();
      return {
        ok: true,
        engine: cfg.engine,
        targetLang: cfg.targetLang,
        renderMode: cfg.renderMode,
        autoTranslate: cfg.autoTranslate,
        siteAlways: cfg.siteAlways,
        siteNever: cfg.siteNever,
        imageMode: cfg.imageMode
      };
    }

    default:
      return { ok: false, error: "unknown message: " + msg.type };
  }
}

async function notifyTabs(msg) {
  try {
    const tabs = await chrome.tabs.query({});
    for (const tab of tabs) {
      if (!tab.id) continue;
      if (tab.url && !/^https?:/.test(tab.url)) continue;
      try {
        await chrome.tabs.sendMessage(tab.id, msg);
      } catch (e) { /* not injected */ }
    }
  } catch (e) { /* noop */ }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.target === "offscreen") return false;
  handle(msg, sender)
    .then((r) => sendResponse(r || { ok: true }))
    .catch((e) => {
      console.warn("lingyi handler error:", e);
      sendResponse({ ok: false, error: String((e && e.message) || e) });
    });
  return true;
});

async function sendToActiveTab(msg) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.id) return;
  try {
    await chrome.tabs.sendMessage(tab.id, msg);
  } catch (e) {
    console.warn("content script not available:", e.message);
  }
}

chrome.commands.onCommand.addListener((command) => {
  if (command === "toggle-translation") sendToActiveTab({ type: "toggle-translation" });
  else if (command === "toggle-bilingual") sendToActiveTab({ type: "switch-render-mode" });
});

function buildMenus(cfg) {
  cfg = cfg || {};
  chrome.contextMenus.removeAll(() => {
    if (cfg.enableContextMenus === false) return;
    const make = (id, title, contexts) => {
      try { chrome.contextMenus.create({ id, title, contexts }); } catch (e) { /* ignore */ }
    };
    if (cfg.ctxPage !== false) make("lingyi-page", "灵译：翻译本页", ["page"]);
    if (cfg.ctxSelection !== false) make("lingyi-selection", "灵译：翻译选中文本", ["selection"]);
    if (cfg.ctxInput !== false) make("lingyi-input", "灵译：翻译输入框选中文本", ["editable"]);
    if (cfg.ctxSite !== false) {
      make("lingyi-always", "灵译：总是翻译此网站", ["page"]);
      make("lingyi-never", "灵译：从不翻译此网站", ["page"]);
    }
    if (cfg.ctxImage !== false) make("lingyi-image", "灵译：翻译此图片", ["image"]);
  });
}

async function rebuildMenus() {
  buildMenus(await getConfig());
}

chrome.runtime.onInstalled.addListener(rebuildMenus);
chrome.runtime.onStartup.addListener(rebuildMenus);

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  const host = tab && tab.url ? new URL(tab.url).hostname : "";
  if (info.menuItemId === "lingyi-always") {
    const cfg = await getConfig();
    const always = (cfg.siteAlways || []).slice();
    const never = (cfg.siteNever || []).filter((h) => h !== host);
    if (host && !always.includes(host)) always.push(host);
    await setConfig({ siteAlways: always, siteNever: never });
    if (tab && tab.id) {
      try { await chrome.tabs.sendMessage(tab.id, { type: "start-translate" }); } catch (e) { /* noop */ }
    }
  } else if (info.menuItemId === "lingyi-never") {
    const cfg = await getConfig();
    const never = (cfg.siteNever || []).slice();
    const always = (cfg.siteAlways || []).filter((h) => h !== host);
    if (host && !never.includes(host)) never.push(host);
    await setConfig({ siteNever: never, siteAlways: always });
    if (tab && tab.id) {
      try { await chrome.tabs.sendMessage(tab.id, { type: "restore" }); } catch (e) { /* noop */ }
    }
  } else if ((info.menuItemId === "lingyi-selection" || info.menuItemId === "lingyi-input") && tab && tab.id) {
    try { await chrome.tabs.sendMessage(tab.id, { type: "translate-selection" }); } catch (e) { /* noop */ }
  } else if (info.menuItemId === "lingyi-image" && tab && tab.id && info.srcUrl) {
    try {
      const cfg = await getConfig();
      const dataUrl = await fetchAsDataURL(info.srcUrl, { referrer: (tab && tab.url) || "" });
      let blocks;
      if ((cfg.imageMode || "ocr") === "multimodal") {
        blocks = await visionEngine.translateImage(dataUrl, cfg.engine.startsWith("ai:") ? cfg.engine.slice(3) : "openai", cfg.targetLang || "zh-CN");
      } else {
        const lines = await runOCR(dataUrl, cfg.ocrLangs || "eng+chi_sim");
        const items = await translateTexts(lines.map((l) => l.text), cfg.targetLang || "zh-CN", cfg.engine);
        const iw = Math.max(1, lines[0] ? (lines[0].imgW || 1) : 1);
        const ih = Math.max(1, lines[0] ? (lines[0].imgH || 1) : 1);
        blocks = lines.map((l, i) => ({
          text: (items[i] && items[i].dst) || l.text,
          x: (l.x / iw) * 100,
          y: (l.y / ih) * 100,
          w: (l.w / iw) * 100,
          h: (l.h / ih) * 100
        }));
      }
      await chrome.tabs.sendMessage(tab.id, { type: "image-translate-result", srcUrl: info.srcUrl, blocks });
    } catch (e) {
      try {
        await chrome.tabs.sendMessage(tab.id, { type: "image-translate-error", srcUrl: info.srcUrl, error: String((e && e.message) || e) });
      } catch (err) { /* noop */ }
    }
  }
});