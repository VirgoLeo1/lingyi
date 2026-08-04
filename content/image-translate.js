// 灵译 — 图片翻译：悬停按钮 + OCR/多模态 + 原位置覆盖译文
(function () {
  if (window.LingyiImage) return;
  var cfg = {};
  var btn = null;
  var currentImg = null;
  var spinner = null;
  var busy = new WeakSet();
  var overlays = new Map(); // 需要 size/forEach 进行同步与自动关闭，故用 Map 而非 WeakMap
  var syncTimer = null;

  function setConfig(c) { cfg = c || {}; }

  // ---------- 悬停按钮 ----------
  function ensureBtn() {
    if (btn) return btn;
    btn = document.createElement("button");
    btn.className = "lingyi-img-btn";
    btn.setAttribute("data-lingyi-skip", "1");
    btn.title = "翻译此图片";
    btn.textContent = "译";
    btn.addEventListener("click", function (e) {
      e.stopPropagation();
      if (currentImg) translateImage(currentImg);
    });
    document.body.appendChild(btn);
    return btn;
  }

  function hideBtn() {
    if (btn) btn.style.display = "none";
    currentImg = null;
  }

  function positionBtn(img) {
    var r = img.getBoundingClientRect();
    if (r.width < 60 || r.height < 60) { hideBtn(); return; }
    btn.style.display = "flex";
    btn.style.left = Math.max(4, r.right - 38) + "px";
    btn.style.top = Math.max(4, r.top + 6) + "px";
  }

  document.addEventListener("mouseover", function (e) {
    var t = e.target;
    if (!t || !t.tagName) return;
    // 悬停在按钮 / 覆盖层上时不隐藏（否则鼠标移到按钮上按钮立即消失，点击无反应）
    if (btn && (t === btn || (t.closest && t.closest(".lingyi-img-btn, .lingyi-img-overlay")))) return;
    var img = t.tagName === "IMG" ? t : (t.closest ? t.closest("img") : null);
    if (!img || !img.src) { hideBtn(); return; }
    if (busy.has(img) || overlays.has(img)) { hideBtn(); return; }
    currentImg = img;
    ensureBtn();
    positionBtn(img);
  }, true);

  document.addEventListener("mousedown", function (e) {
    if (btn && e.target !== btn && !e.target.closest(".lingyi-img-overlay")) hideBtn();
  }, true);

  window.addEventListener("scroll", function () {
    if (currentImg && btn && btn.style.display !== "none" && currentImg.isConnected) positionBtn(currentImg);
    syncAll();
  }, true);

  window.addEventListener("resize", syncAll);

  // ---------- 数据获取 ----------
  function getDataUrl(img) {
    if (img.src && img.src.indexOf("data:") === 0) return Promise.resolve(img.src);
    return new Promise(function (resolve) {
      try {
        var canvas = document.createElement("canvas");
        canvas.width = img.naturalWidth || img.width || 100;
        canvas.height = img.naturalHeight || img.height || 100;
        var ctx = canvas.getContext("2d");
        var tmp = new Image();
        tmp.crossOrigin = "anonymous";
        tmp.onload = function () {
          try { ctx.drawImage(tmp, 0, 0, canvas.width, canvas.height); resolve(canvas.toDataURL("image/png")); }
          catch (e) { resolve(""); }
        };
        tmp.onerror = function () { resolve(""); };
        tmp.src = img.currentSrc || img.src;
      } catch (e) {
        resolve("");
      }
    });
  }

  // ---------- 翻译流程 ----------
  async function translateImage(img) {
    if (busy.has(img)) return;
    busy.add(img);
    showSpinner(img, "OCR/翻译中…");
    hideBtn();
    try {
      var dataUrl = await getDataUrl(img);
      var resp = await chrome.runtime.sendMessage({
        type: "image-translate",
        // 广告图 / srcset 懒加载图：currentSrc 才是真实加载的 URL，后台据此直接下载
        srcUrl: img.currentSrc || img.src,
        currentSrc: img.currentSrc || img.src,
        dataUrl: dataUrl,
        referrer: location.href,
        mode: cfg.imageMode || "ocr",
        targetLang: cfg.targetLang || "zh-CN"
      });
      if (!resp || !resp.ok) throw new Error((resp && resp.error) || "翻译失败");
      showOverlay(img, resp.blocks || []);
    } catch (e) {
      var em = (e && e.message) || String(e);
      console.error("[灵译 图片翻译失败]", e && e.stack ? e.stack : e);
      if (/context invalidated|Extension context/i.test(em)) {
        toast("扩展已更新或后台重启，请刷新页面后重试");
      } else {
        toast("图片翻译失败：" + em);
      }
    } finally {
      busy.delete(img);
      hideSpinner();
    }
  }

  // ---------- 覆盖层 ----------
  function showOverlay(img, blocks) {
    var existing = overlays.get(img);
    if (existing && existing.parentNode) existing.remove();

    var ov = document.createElement("div");
    ov.className = "lingyi-img-overlay";
    ov.setAttribute("data-lingyi-skip", "1");
    var close = document.createElement("button");
    close.className = "lingyi-img-close";
    close.title = "关闭";
    close.textContent = "×";
    close.addEventListener("click", function () {
      ov.remove();
      overlays.delete(img);
      if (!document.querySelector(".lingyi-img-overlay")) stopSync();
    });
    ov.appendChild(close);

    (blocks || []).forEach(function (b) {
      var div = document.createElement("div");
      div.className = "lingyi-img-block";
      div.textContent = b.text || "";
      div.dataset.x = b.x; div.dataset.y = b.y; div.dataset.w = b.w; div.dataset.h = b.h;
      ov.appendChild(div);
    });

    document.body.appendChild(ov);
    overlays.set(img, ov);
    syncOverlay(img, ov);
    startSync();
  }

  function syncOverlay(img, ov) {
    if (!img.isConnected) return;
    var r = img.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) return;
    ov.style.left = r.left + "px";
    ov.style.top = r.top + "px";
    ov.style.width = r.width + "px";
    ov.style.height = r.height + "px";
    var blocks = ov.querySelectorAll(".lingyi-img-block");
    for (var i = 0; i < blocks.length; i++) {
      var b = blocks[i];
      var x = Number(b.dataset.x) || 0, y = Number(b.dataset.y) || 0, w = Number(b.dataset.w) || 10, h = Number(b.dataset.h) || 5;
      b.style.left = x + "%";
      b.style.top = y + "%";
      b.style.width = Math.max(1, w) + "%";
      b.style.height = Math.max(2, h) + "%";
      var blockW = r.width * w / 100;
      var blockH = r.height * h / 100;
      var base = Math.max(8, Math.min(60, blockH * (Number(cfg.imgFontScale) || 0.5)));
      var len = (b.textContent || "").length;
      if (len > 0 && blockW > 8) {
        var fit = Math.min(base, blockW / (len * 0.62));
        base = Math.max(7, fit);
      }
      b.style.fontSize = base + "px";
      b.style.backgroundColor = cfg.imgCoverBg || "rgba(0,0,0,0.82)";
      b.style.color = cfg.imgCoverColor || "#ffffff";
    }
  }

  // 图片被缩小 / 滑出屏幕 / 被隐藏时是否应自动关闭译文覆盖层
  function shouldAutoClose(img) {
    var r = img.getBoundingClientRect();
    if (r.width < 16 || r.height < 16) return true;
    var vw = window.innerWidth || 0;
    var vh = window.innerHeight || 0;
    if (r.bottom <= 0 || r.top >= vh || r.right <= 0 || r.left >= vw) return true;
    return false;
  }

  function syncAll() {
    if (!overlays.size) return;
    overlays.forEach(function (ov, img) {
      if (!ov.parentNode || !img.isConnected) { ov.remove(); overlays.delete(img); return; }
      // 开启设置时：图片缩小、完全滑出视窗或被隐藏则自动关闭评文
      if (cfg.imgAutoClose !== false && shouldAutoClose(img)) { ov.remove(); overlays.delete(img); return; }
      syncOverlay(img, ov);
    });
    if (!overlays.size) stopSync();
  }

  function startSync() {
    if (syncTimer) return;
    syncTimer = setInterval(syncAll, 600);
  }

  function stopSync() {
    if (syncTimer) { clearInterval(syncTimer); syncTimer = null; }
  }

  // ---------- 右键菜单结果 ----------
  function findImgBySrc(srcUrl) {
    var list = document.querySelectorAll("img");
    for (var i = 0; i < list.length; i++) {
      if (list[i].src === srcUrl || list[i].currentSrc === srcUrl) return list[i];
    }
    return null;
  }

  function showResult(srcUrl, blocks) {
    var img = findImgBySrc(srcUrl);
    if (img) showOverlay(img, blocks || []);
  }

  function showError(srcUrl, err) {
    toast("图片翻译失败：" + (err || "未知错误"));
  }

  // ---------- 小工具 ----------
  function showSpinner(img, text) {
    if (!spinner) { spinner = document.createElement("div"); spinner.className = "lingyi-img-spinner"; spinner.setAttribute("data-lingyi-skip", "1"); document.body.appendChild(spinner); }
    var r = img.getBoundingClientRect();
    spinner.textContent = text || "处理中…";
    spinner.style.display = "block";
    spinner.style.left = Math.max(8, r.left) + "px";
    spinner.style.top = Math.max(8, r.bottom + 8) + "px";
  }

  function hideSpinner() {
    if (spinner) spinner.style.display = "none";
  }

  function toast(msg) {
    var el = document.createElement("div");
    el.className = "lingyi-toast";
    el.setAttribute("data-lingyi-skip", "1");
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(function () { el.remove(); }, 3200);
  }

  // Alt+A 关闭翻译 / 恢复原文时，立即关闭所有图片译文覆盖层与悬浮按钮
  function closeAll() {
    overlays.forEach(function (ov) {
      if (ov && ov.parentNode) ov.remove();
    });
    overlays.clear();
    stopSync();
    hideBtn();
    hideSpinner();
  }

  window.LingyiImage = {
    setConfig: setConfig,
    showResult: showResult,
    showError: showError,
    translateImage: translateImage,
    closeAll: closeAll
  };
})();