// 灵译 — offscreen 文档：本地 Tesseract.js OCR（扩展页 CSP 仅允许本地脚本）
let tesseractWorker = null;
let workerLangs = "";

const CONFIG_KEY = "lingyi_config";

// 过滤 Tesseract 核心的无害噪音日志（图片缺少 DPI 时的 "Estimating resolution as ..."）
try {
  var __ocrNoise = /estimating resolution/i;
  var __ocrRealWarn = console.warn.bind(console);
  var __ocrRealError = console.error.bind(console);
  var __ocrFilter = function (fn) {
    return function () {
      var first = String(arguments[0] || "");
      if (__ocrNoise.test(first)) return undefined;
      return fn.apply(console, arguments);
    };
  };
  console.warn = __ocrFilter(__ocrRealWarn);
  console.error = __ocrFilter(__ocrRealError);
} catch (e) { /* noop */ }

async function readConfig() {
  try {
    const { [CONFIG_KEY]: cfg } = await chrome.storage.local.get(CONFIG_KEY);
    return cfg || {};
  } catch (e) {
    return {};
  }
}

// 仅允许本地/扩展内路径：http/https/CDN 地址会被扩展页 CSP 拦截，
// 导致 worker/wasm 加载失败（表现为 ReferenceError: I is not defined 等），一律回退到内置本地文件。
function resolvePath(p, fallback) {
  var v = p && String(p).trim();
  if (!v) return fallback;
  if (/^(https?:)?\/\//i.test(v) || /^[a-z][a-z0-9+.-]*:\/\//i.test(v)) return fallback;
  return v;
}

async function getWorker(langs) {
  const cfg = await readConfig();
  const want = langs || cfg.ocrLangs || "eng+chi_sim";
  if (tesseractWorker && workerLangs === want) return tesseractWorker;

  const localCore = chrome.runtime.getURL("lib/tesseract/tesseract-core.wasm.js");
  const localWorker = chrome.runtime.getURL("offscreen/ocr-worker-wrapper.js");
  const localWorkerRaw = chrome.runtime.getURL("lib/tesseract/worker.min.js");
  const localLang = chrome.runtime.getURL("lib/tesseract/tessdata/");

  const options = {
    corePath: resolvePath(cfg.ocrCorePath, localCore),
    workerPath: resolvePath(cfg.ocrWorkerPath, localWorker),
    langPath: resolvePath(cfg.ocrLangPath, localLang),
    workerBlobURL: false,
    gzip: false,
    logger: (m) => { if (m.status === "recognizing text") console.log("[灵译 OCR]", Math.round(m.progress * 100) + "%"); }
  };

  if (tesseractWorker) {
    try { await tesseractWorker.terminate(); } catch (e) { /* noop */ }
    tesseractWorker = null;
  }
  try {
    tesseractWorker = await Tesseract.createWorker(want, 1, options);
    workerLangs = want;
    return tesseractWorker;
  } catch (e) {
    // 过滤噪音的包装 worker 初始化失败：回退到原生 worker，保证 OCR 仍可用
    if (options.workerPath === localWorker) {
      try {
        tesseractWorker = await Tesseract.createWorker(want, 1, Object.assign({}, options, { workerPath: localWorkerRaw }));
        workerLangs = want;
        return tesseractWorker;
      } catch (e2) { /* fall through */ }
    }
    tesseractWorker = null;
    workerLangs = "";
    throw e;
  }
}

// 解码图片：浏览器统一解码（WebP/AVIF 等），并转成 Tesseract 可读的 PNG
function decodeImage(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("图片解码失败"));
    img.src = dataUrl;
  });
}

async function normalizeToPng(dataUrl) {
  const img = await decodeImage(dataUrl);
  const origW = img.naturalWidth || img.width || 0;
  const origH = img.naturalHeight || img.height || 0;
  if (!origW || !origH) throw new Error("图片尺寸无效");
  // 超大图等比缩到 2400px 内：Tesseract 识别更快更稳，坐标按缩放比例换算回原图
  const MAX_EDGE = 2400;
  let scale = 1;
  let drawW = origW, drawH = origH;
  if (Math.max(origW, origH) > MAX_EDGE) {
    scale = MAX_EDGE / Math.max(origW, origH);
    drawW = Math.max(1, Math.round(origW * scale));
    drawH = Math.max(1, Math.round(origH * scale));
  }
  // PNG/JPEG 且未缩放时直接复用，避免无谓的二次编码；其余格式（WebP/AVIF 等）统一转 PNG
  if (/^data:image\/(png|jpe?g)/i.test(dataUrl) && scale === 1) {
    return { pngUrl: dataUrl, width: origW, height: origH, scale: 1 };
  }
  const canvas = document.createElement("canvas");
  canvas.width = drawW;
  canvas.height = drawH;
  canvas.getContext("2d").drawImage(img, 0, 0, drawW, drawH);
  return { pngUrl: canvas.toDataURL("image/png"), width: origW, height: origH, scale };
}

async function runOCR(dataUrl, langs) {
  const worker = await getWorker(langs);
  try {
    await worker.setParameters({ tessedit_pageseg_mode: "3" });
  } catch (e) { /* non-fatal */ }
  // 统一转 PNG（部分格式 Tesseract 核心无法直接读取）；失败则退回原图
  let imgW = 0, imgH = 0, imgScale = 1, ocrUrl = dataUrl;
  try {
    const norm = await normalizeToPng(dataUrl);
    ocrUrl = norm.pngUrl;
    imgW = norm.width;   // 原图尺寸（百分比换算基准）
    imgH = norm.height;
    imgScale = norm.scale || 1;
  } catch (e) { /* 解码失败：直接用原数据 */ }
  // Tesseract 输出的是“缩放后图片”的坐标，换算回原图坐标
  const toOrig = function (v) { return imgScale > 0 ? v / imgScale : v; };
  // 显式请求 blocks 输出：Tesseract.js v5 默认不生成结构化行数据，只有 text
  let result;
  try {
    result = await worker.recognize(ocrUrl, {}, { text: true, blocks: true, tsv: true, words: true });
  } catch (e) {
    // 识别失败：worker 内部状态可能已损坏（wasm 加载失败 / 数据缺失等），
    // 销毁并清空缓存，下次调用重新创建，避免旧 worker 反复报错
    try { await worker.terminate(); } catch (e2) { /* noop */ }
    tesseractWorker = null;
    workerLangs = "";
    throw e;
  }
  const data = (result && result.data) || {};
  const lines = [];
  const pushLine = (text, x, y, w, h) => {
    const t = String(text || "").trim();
    if (!t) return;
    lines.push({ text: t, x: Math.max(0, toOrig(x)), y: Math.max(0, toOrig(y)), w: Math.max(1, toOrig(w)), h: Math.max(1, toOrig(h)), imgW, imgH });
  };
  // 拼接词文本：相邻字符均为 CJK 时不加空格，否则加空格
  function joinWords(words) {
    const isCjk = (s) => /[\u4e00-\u9fff\u3400-\u4dbf\u3040-\u30ff\uac00-\ud7af]/.test(s);
    let out = "";
    for (let i = 0; i < words.length; i++) {
      const t = String(words[i].text || "").trim();
      if (!t) continue;
      if (out && !(isCjk(out[out.length - 1]) && isCjk(t[0]))) out += " ";
      out += t;
    }
    return out.trim();
  }
  // 同一行内按横向大间隔拆成多个独立块：多个短句 / 左右结构时避免被合并成一行
  function splitLineByGaps(ln) {
    if (!ln || !ln.bbox) return [];
    const words = (Array.isArray(ln.words) ? ln.words : []).filter((w) => w && w.bbox && String(w.text || "").trim());
    if (words.length < 2) {
      return [{ text: String(ln.text || "").trim(), x: ln.bbox.x0, y: ln.bbox.y0, w: ln.bbox.x1 - ln.bbox.x0, h: ln.bbox.y1 - ln.bbox.y0 }];
    }
    const h = Math.max(1, (ln.bbox.y1 - ln.bbox.y0) || 1);
    const gaps = [];
    for (let i = 1; i < words.length; i++) gaps.push(words[i].bbox.x0 - words[i - 1].bbox.x1);
    const sorted = gaps.slice().sort((a, b) => a - b);
    // 词多时用中位数；3 词时用最小间隔；2 词时只用绝对阈值（避免用间隔本身作基准而无法拆分）
    const base = gaps.length >= 3 ? sorted[Math.floor(sorted.length / 2)] : (gaps.length === 1 ? 0 : Math.min.apply(null, gaps));
    const avgW = words.reduce((s, w) => s + (w.bbox.x1 - w.bbox.x0), 0) / words.length;
    const threshold = Math.max(base * 2.5, h * 0.5, avgW * 0.6);
    const segs = [];
    let cur = [words[0]];
    for (let i = 1; i < words.length; i++) {
      const gap = words[i].bbox.x0 - words[i - 1].bbox.x1;
      if (gap > threshold) { segs.push(cur); cur = [words[i]]; }
      else cur.push(words[i]);
    }
    segs.push(cur);
    return segs.map((seg) => {
      const x0 = Math.min.apply(null, seg.map((w) => w.bbox.x0));
      const y0 = Math.min.apply(null, seg.map((w) => w.bbox.y0));
      const x1 = Math.max.apply(null, seg.map((w) => w.bbox.x1));
      const y1 = Math.max.apply(null, seg.map((w) => w.bbox.y1));
      return { text: joinWords(seg), x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    });
  }
  // 兜底 1：只有 word 级数据时，按纵向重叠分组为行
  function groupWordsByRows(wordList) {
    const ws = (wordList || []).filter((w) => w && w.bbox && String(w.text || "").trim());
    ws.sort((a, b) => (a.bbox.y0 - b.bbox.y0) || (a.bbox.x0 - b.bbox.x0));
    const rows = [];
    for (const w of ws) {
      let placed = false;
      for (const r of rows) {
        if (w.bbox.y0 <= r.maxY + 4) {
          r.words.push(w);
          r.maxY = Math.max(r.maxY, w.bbox.y1);
          placed = true;
          break;
        }
      }
      if (!placed) rows.push({ words: [w], maxY: w.bbox.y1 });
    }
    for (const r of rows) r.words.sort((a, b) => a.bbox.x0 - b.bbox.x0);
    return rows;
  }
  // v5：blocks[].paragraphs[].lines[]（兼容 v4 的 blocks[].lines / paragraphs[].lines）
  if (Array.isArray(data.blocks)) {
    for (const block of data.blocks) {
      const paras = (block && block.paragraphs) || (block && block.paragraph ? [block.paragraph] : []);
      for (const para of paras) {
        const plines = (para && para.lines) || [];
        for (const ln of plines) {
          const segs = splitLineByGaps(ln);
          for (const seg of segs) pushLine(seg.text, seg.x, seg.y, seg.w, seg.h);
        }
      }
    }
  }
  if (!lines.length && Array.isArray(data.words) && data.words.length) {
    const rows = groupWordsByRows(data.words);
    for (const row of rows) {
      const x0 = Math.min.apply(null, row.words.map((w) => w.bbox.x0));
      const y0 = Math.min.apply(null, row.words.map((w) => w.bbox.y0));
      const x1 = Math.max.apply(null, row.words.map((w) => w.bbox.x1));
      const y1 = Math.max.apply(null, row.words.map((w) => w.bbox.y1));
      const segs = splitLineByGaps({ text: "", bbox: { x0, y0, x1, y1 }, words: row.words });
      for (const seg of segs) pushLine(seg.text, seg.x, seg.y, seg.w, seg.h);
    }
  }
  // 兜底 2：只有整段文本时，按文本行从上到下铺满整图（坐标直接使用原图空间）
  if (!lines.length && data.text) {
    const rows = String(data.text).split("\n").map((s) => s.trim()).filter(Boolean);
    const rowH = rows.length ? Math.max(20, Math.round(imgH / rows.length)) : 20;
    rows.forEach((t, i) => {
      const tt = String(t || "").trim();
      if (!tt) return;
      lines.push({ text: tt, x: 0, y: i * rowH, w: imgW || 100, h: rowH, imgW, imgH });
    });
  }
  return lines;
}

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (!request || request.target !== "offscreen") return false;
  if (request.action === "RUN_OCR") {
    // 超时防护：worker 损坏后 recognize 可能永久挂起不 reject，
    // 超时后销毁 worker 并返回错误，允许下一次重新创建
    const timer = setTimeout(() => {
      if (tesseractWorker) { try { tesseractWorker.terminate(); } catch (e) { /* noop */ } }
      tesseractWorker = null;
      workerLangs = "";
      sendResponse({ success: false, error: "OCR 超时，请重试" });
    }, 120000);
    runOCR(request.dataUrl, request.langs)
      .then((result) => { clearTimeout(timer); sendResponse({ success: true, result }); })
      .catch((err) => {
        clearTimeout(timer);
        console.error("[灵译 OCR error]", err && err.stack ? err.stack : err);
        sendResponse({ success: false, error: String((err && err.message) || err) });
      });
    return true;
  }
  return false;
});

console.log("[灵译 OCR offscreen ready]");