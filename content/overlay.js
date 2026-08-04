// 灵译 — 悬浮状态栏 / 进度条
(function () {
  if (window.LingyiOverlay) return;
  var el = null;
  var timer = null;
  var cancelCb = null;

  function getEl() {
    if (el) return el;
    el = document.createElement("div");
    el.id = "lingyi-overlay";
    el.setAttribute("data-lingyi-skip", "1");
    el.innerHTML =
      '<div class="lingyi-ov-title">灵译 Lingual AI</div>' +
      '<div class="lingyi-ov-text">准备就绪</div>' +
      '<div class="lingyi-ov-bar"><div class="lingyi-ov-progress"></div></div>' +
      '<button class="lingyi-ov-cancel" title="取消/关闭">×</button>';
    document.body.appendChild(el);
    el.querySelector(".lingyi-ov-cancel").addEventListener("click", function () {
      window.LingyiOverlay.hide();
      if (cancelCb) { var cb = cancelCb; cancelCb = null; cb(); }
    });
    var dragging = false, sx = 0, sy = 0;
    el.addEventListener("mousedown", function (e) {
      if (e.target.closest(".lingyi-ov-cancel")) return;
      dragging = true; sx = e.clientX - el.offsetLeft; sy = e.clientY - el.offsetTop;
      e.preventDefault();
    });
    window.addEventListener("mousemove", function (e) {
      if (!dragging) return;
      el.style.left = (e.clientX - sx) + "px";
      el.style.top = (e.clientY - sy) + "px";
      el.style.right = "auto";
    });
    window.addEventListener("mouseup", function () { dragging = false; });
    return el;
  }

  window.LingyiOverlay = {
    show: function (opts) {
      if (typeof opts === "string") opts = { title: opts };
      opts = opts || {};
      var e = getEl();
      e.style.display = "block";
      e.style.opacity = "1";
      var txt = e.querySelector(".lingyi-ov-text");
      var bar = e.querySelector(".lingyi-ov-progress");
      if (txt) txt.textContent = opts.title || "翻译中…";
      if (bar) bar.style.width = (opts.pct || 0) + "%";
      if (opts.onCancel) cancelCb = opts.onCancel;
      if (timer) clearTimeout(timer);
    },
    setPct: function (pct, title) {
      var e = getEl();
      e.style.display = "block";
      var txt = e.querySelector(".lingyi-ov-text");
      var bar = e.querySelector(".lingyi-ov-progress");
      if (title && txt) txt.textContent = title;
      if (bar) bar.style.width = Math.max(0, Math.min(100, pct)) + "%";
    },
    hide: function () {
      timer = setTimeout(function () {
        if (el) { el.style.opacity = "0"; setTimeout(function () { if (el) el.style.display = "none"; }, 200); }
      }, 600);
    },
    error: function (msg) {
      this.show({ title: msg ? "错误：" + msg : "错误", pct: 100 });
      setTimeout(function () { window.LingyiOverlay.hide(); }, 6000);
    }
  };
})();