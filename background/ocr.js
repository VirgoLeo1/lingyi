// 后台 OCR：调度 offscreen document 中的 Tesseract.js
let offscreenCreated = false;

async function ensureOffscreen(force) {
  if (offscreenCreated && !force) return;
  try {
    if (force) {
      try { await chrome.offscreen.closeDocument(); } catch (e) { /* 没有已存在的文档 */ }
    }
    await chrome.offscreen.createDocument({
      url: "offscreen/offscreen.html",
      reasons: ["BLOBS"],
      justification: "Run local Tesseract.js OCR on page images for image translation"
    });
    offscreenCreated = true;
  } catch (e) {
    // 文档已存在（可能是上一次创建的，或 Chrome 尚未回收）：视为可用
    if (/already exists|multiple offscreen/i.test(String(e.message))) {
      offscreenCreated = true;
    } else {
      throw e;
    }
  }
}

async function sendOcr(dataUrl, langs, attempt) {
  try {
    const resp = await chrome.runtime.sendMessage({
      target: "offscreen",
      action: "RUN_OCR",
      dataUrl,
      langs
    });
    if (!resp || !resp.success) throw new Error((resp && resp.error) || "OCR failed");
    return resp.result;
  } catch (e) {
    const msg = String((e && e.message) || e);
    // 扩展/offscreen 上下文失效（后台重启、文档被 Chrome 回收等），
    // 或 Tesseract worker 损坏（wasm 加载失败 / ReferenceError: I is not defined 等）：重建 offscreen 后重试
    if (attempt > 0 && /context invalidated|Receiving end does not exist|Could not establish connection|Cannot access|Extension context|I is not defined|ReferenceError|wasm|Cannot instantiate|RuntimeError/i.test(msg)) {
      offscreenCreated = false;
      await ensureOffscreen(true);
      return sendOcr(dataUrl, langs, attempt - 1);
    }
    throw e;
  }
}

export async function runOCR(dataUrl, langs) {
  await ensureOffscreen(false);
  return sendOcr(dataUrl, langs, 2);
}