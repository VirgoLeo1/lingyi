// 灵译 — 主编排：全页流式翻译 / 边看边译 / 双语切换 / 选中文本流式翻译
(function () {
  if (window.LingyiMain) return;
  window.LingyiMain = true;

  var config = null;
  function setConfig(cfg) { config = cfg || null; }
  var translated = false;
  var busy = false;
  var abort = false;
  var FREE = ["google", "microsoft"];
  var lastCfgKey = null;
  var retranslateTimer = null;

  // 边看边译：未翻译段落池
  var pendingPool = [];
  var flushPending = false;
  var flushInterval = null;
  var chunkQueue = Promise.resolve();

  function cfgKey(cfg) {
    return [
      cfg.renderMode, cfg.blockRender, cfg.targetLang, cfg.engine, cfg.styleInherit,
      cfg.fontSize, cfg.fontWeight, cfg.color, cfg.fontFamily,
      cfg.lineBreak, cfg.lineBreakMode, cfg.filterSameLang,
      cfg.translationFirst, cfg.wrapMode, cfg.wrapMaxChars, cfg.loadingStyle,
      cfg.minSegmentChars, cfg.translateAllRegions, cfg.translateSidebar,
      cfg.translateToBottom, cfg.detectSameLang, cfg.translateTitle, cfg.preTranslateChars
    ].join("|");
  }

  function scheduleRetranslate() {
    if (retranslateTimer) clearTimeout(retranslateTimer);
    retranslateTimer = setTimeout(function () {
      retranslateTimer = null;
      if (translated || window.LingyiRenderer.hasRendered()) startTranslation();
    }, 400);
  }

  function toast(msg) {
    var el = document.createElement("div");
    el.className = "lingyi-toast";
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(function () { el.remove(); }, 3200);
  }

  // ---------- 页面特调（X/Twitter 等动态 SPA） ----------
  var PAGE_TUNING = {
    "x.com": {
      target: "main, [data-testid='primaryColumn']",
      containerSelector: "[data-testid='tweetText'], [data-testid='UserDescription']",
      skip: [
        "[data-testid='sidebarColumn']",
        "[data-testid='inlineReplyComposer']",
        "[data-testid='placementTracking']",
        "[data-testid='trend']",
        "header[role='banner']",
        "nav",
        "[role='button']",
        "[role='tab']",
        "[role='search']",
        "[role='navigation']"
      ]
    },
    "twitter.com": {
      target: "main, [data-testid='primaryColumn']",
      containerSelector: "[data-testid='tweetText'], [data-testid='UserDescription']",
      skip: [
        "[data-testid='sidebarColumn']",
        "[data-testid='inlineReplyComposer']",
        "[data-testid='placementTracking']",
        "[data-testid='trend']",
        "header[role='banner']",
        "nav",
        "[role='button']",
        "[role='tab']",
        "[role='search']",
        "[role='navigation']"
      ]
    }
  };

  function pageHost() {
    return location.hostname.replace(/^www\./, "");
  }

  // 站点特调：段落容器选择器（把整段文本作为一个段落分组并整段显示译文）
  function pageContainerSelector() {
    var t = PAGE_TUNING[pageHost()];
    return (t && t.containerSelector) || "";
  }

  // 智能区域跳过：由配置计算（所有区域 / 侧边栏 / 站点特调）
  function buildSkipSelectors(cfg) {
    var list = [];
    if (!cfg.translateAllRegions) {
      list.push("nav", "[role='navigation']", "[role='banner']", "[role='contentinfo']", "[role='menu']");
    }
    if (!cfg.translateSidebar) {
      list.push("aside", "[role='complementary']");
    }
    var t = PAGE_TUNING[pageHost()];
    if (t) list = list.concat(t.skip);
    if (window.LingyiWalker.setSkipSelectors) window.LingyiWalker.setSkipSelectors(list);
  }

  function applyPageTuning() {
    if (!window.LingyiWalker.setTarget) return;
    var t = PAGE_TUNING[pageHost()];
    if (!t) return;
    var trySet = function () {
      var cur = window.LingyiWalker.getTarget && window.LingyiWalker.getTarget();
      if (cur && cur !== document.body) return;
      var el = document.querySelector(t.target);
      if (el) window.LingyiWalker.setTarget(el);
    };
    trySet();
    if (!document.querySelector(t.target)) {
      var timer = setInterval(function () {
        var el = document.querySelector(t.target);
        if (el) { window.LingyiWalker.setTarget(el); clearInterval(timer); }
      }, 800);
      setTimeout(function () { clearInterval(timer); }, 20000);
    }
  }

  // ---------- 选中文本流式翻译面板 ----------
  var Stream = {
    panels: {},
    open: function (reqId, rect) {
      var panel = document.createElement("div");
      panel.className = "lingyi-panel";
      panel.innerHTML =
        '<div class="lingyi-panel-head"><span>灵译翻译</span><button class="lingyi-panel-close" title="关闭">×</button></div>' +
        '<div class="lingyi-panel-body"></div>' +
        '<button class="lingyi-panel-copy">复制</button>';
      var body = panel.querySelector(".lingyi-panel-body");
      var close = panel.querySelector(".lingyi-panel-close");
      close.addEventListener("click", function () { panel.remove(); delete Stream.panels[reqId]; });
      panel.querySelector(".lingyi-panel-copy").addEventListener("click", function () {
        try { navigator.clipboard.writeText(body.textContent); toast("已复制"); } catch (e) { /* noop */ }
      });
      document.body.appendChild(panel);
      if (rect) {
        var left = Math.min(rect.left, window.innerWidth - 440);
        var top = rect.bottom + 8 < window.innerHeight - 120 ? rect.bottom + 8 : Math.max(8, rect.top - 140);
        panel.style.left = Math.max(8, left) + "px";
        panel.style.top = top + "px";
      } else {
        panel.style.left = "50%";
        panel.style.top = "40%";
        panel.style.transform = "translateX(-50%)";
      }
      Stream.panels[reqId] = { panel: panel, body: body };
      return body;
    },
    delta: function (reqId, text) {
      var p = Stream.panels[reqId];
      if (p) p.body.textContent = text;
    },
    end: function (reqId, text) {
      var p = Stream.panels[reqId];
      if (p) p.body.textContent = text;
    }
  };

  // ---------- 初始化 ----------
  async function init() {
    buildSkipSelectors(config || {});
    applyPageTuning();
    try {
      var resp = await chrome.runtime.sendMessage({ type: "get-config" });
      config = (resp && resp.config) ? resp.config : null;
    } catch (e) { config = null; }
    if (!config) return;
    buildSkipSelectors(config);
    setConfig(config);
    if (window.LingyiImage && window.LingyiImage.setConfig) window.LingyiImage.setConfig(config);
    lastCfgKey = cfgKey(config);
    window.LingyiRenderer.setMode(config.renderMode);
    window.LingyiObserver.start(onNewGroups, { skipTags: config.skipTags, minChars: config.minSegmentChars, containerSelector: pageContainerSelector(), filterSameLang: !!config.filterSameLang, targetLang: config.targetLang });
    try {
      var ck = await chrome.runtime.sendMessage({ type: "auto-check", host: location.hostname });
      if (ck && ck.ok && ck.auto) startTranslation(ck.targetLang);
    } catch (e) { /* noop */ }
  }

  // ---------- 可视区域判断 ----------
  function isNearViewport(g, margin) {
    margin = margin || Math.max(1200, Math.round(window.innerHeight * 2.2));
    var r = g.rect;
    if (!r) return true;
    return r.bottom > -margin && r.top < window.innerHeight + margin;
  }

  // 文档顶部前 N 字符的段落（无需滚动）
  function topPrefetch(groups, chars) {
    var n = Number(chars) || 0;
    if (!n) return [];
    var out = [];
    var acc = 0;
    for (var i = 0; i < groups.length; i++) {
      if (acc >= n) break;
      out.push(groups[i]);
      acc += groups[i].text.length;
    }
    return out;
  }

  function mergeUnique(a, b) {
    var seen = new Set();
    var out = [];
    a.concat(b).forEach(function (g) {
      if (!seen.has(g)) { seen.add(g); out.push(g); }
    });
    return out;
  }

  // ---------- 段落池（边看边译） ----------
  function clearPendingPool() {
    pendingPool = [];
    stopPoolFlush();
  }

  function startPoolFlush() {
    window.addEventListener("scroll", scheduleFlush, true);
    window.addEventListener("resize", scheduleFlush);
    if (!flushInterval) flushInterval = setInterval(flushVisible, 900);
  }

  function stopPoolFlush() {
    window.removeEventListener("scroll", scheduleFlush, true);
    window.removeEventListener("resize", scheduleFlush);
    if (flushInterval) { clearInterval(flushInterval); flushInterval = null; }
  }

  function scheduleFlush() {
    if (flushPending) return;
    flushPending = true;
    setTimeout(function () {
      flushPending = false;
      flushVisible();
    }, 200);
  }

  // 刷新组的位置：collectGroups 时的 rect 是旧视口坐标，滚动后必须重算才能跟随视图翻译
  function refreshGroupRect(g) {
    try {
      var el = g.blockKey || (g.nodes[0] && g.nodes[0].parentNode);
      if (el && el.getBoundingClientRect) g.rect = el.getBoundingClientRect();
    } catch (e) { /* 节点已脱离文档 */ }
  }

  function flushVisible() {
    if (busy || abort || !pendingPool.length) return;
    var hit = [];
    var rest = [];
    for (var i = 0; i < pendingPool.length; i++) {
      var g = pendingPool[i];
      if (!g.nodes[0] || !g.nodes[0].parentNode) continue;
      refreshGroupRect(g);
      if (isNearViewport(g)) hit.push(g);
      else rest.push(g);
    }
    pendingPool = rest;
    if (hit.length) {
      var tl = (config && config.targetLang) || "zh-CN";
      translateChunks(hit, tl);
    }
  }

  // ---------- 消息处理 ----------
  function onNewGroups(groups) {
    if (!config) return;
    if (!(translated || window.LingyiRenderer.hasRendered())) return;
    if (abort || !groups.length) return;
    var list = groups;
    if (!config.translateToBottom) {
      var vis = groups.filter(function (g) { return isNearViewport(g); });
      var rest = groups.filter(function (g) { return !isNearViewport(g); });
      if (rest.length) { pendingPool = pendingPool.concat(rest); startPoolFlush(); }
      list = vis;
    }
    if (!list.length) return;
    translateChunks(list, config.targetLang);
  }

  chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
    if (!msg || !msg.type) return;
    switch (msg.type) {
      case "toggle-translation":
        // Alt+A：已开启（含翻译进行中）→ 关闭并恢复原文；未开启 → 开始翻译
        if (translated || window.LingyiRenderer.hasRendered()) {
          if (busy) abort = true;
          restoreOriginal();
        } else if (busy) {
          abort = true;
        } else {
          startTranslation();
        }
        break;
      case "start-translate":
        startTranslation(msg.targetLang);
        break;
      case "restore":
        restoreOriginal();
        break;
      case "set-render-mode":
        window.LingyiRenderer.setMode(msg.mode === "replace" ? "replace" : "bilingual");
        if (config) config.renderMode = msg.mode;
        scheduleRetranslate();
        break;
      case "switch-render-mode": {
        var next = window.LingyiRenderer.getMode() === "bilingual" ? "replace" : "bilingual";
        window.LingyiRenderer.setMode(next);
        if (config) config.renderMode = next;
        chrome.runtime.sendMessage({ type: "set-config", config: { renderMode: next } }).catch(function () {});
        toast(next === "bilingual" ? "已切换为双语模式（Alt+Q）" : "已切换为纯翻译模式（Alt+Q）");
        break;
      }
      case "config-updated":
        if (msg.config) {
          var prevKey = lastCfgKey;
          setConfig(msg.config);
          if (window.LingyiImage && window.LingyiImage.setConfig) window.LingyiImage.setConfig(config);
          lastCfgKey = cfgKey(config);
          buildSkipSelectors(config);
          window.LingyiRenderer.setMode(msg.config.renderMode);
          window.LingyiObserver.restart();
          if ((translated || window.LingyiRenderer.hasRendered()) && prevKey !== null && prevKey !== lastCfgKey) {
            scheduleRetranslate();
          }
        }
        break;
      case "translate-selection":
        translateSelection();
        break;
      case "lingyi-stream-delta":
        Stream.delta(msg.reqId, msg.text);
        break;
      case "lingyi-stream-end":
        Stream.end(msg.reqId, msg.text);
        break;
      case "image-translate-result":
        if (window.LingyiImage) window.LingyiImage.showResult(msg.srcUrl, msg.blocks);
        break;
      case "image-translate-error":
        if (window.LingyiImage) window.LingyiImage.showError(msg.srcUrl, msg.error);
        break;
      case "get-page-state":
        if (sendResponse) sendResponse({ ok: true, translated: translated || window.LingyiRenderer.hasRendered(), busy: busy });
        break;
    }
  });

  // ---------- 全页翻译（流式 / 翻到底部） ----------
  async function startTranslation(targetLang) {
    if (busy) return;
    var cfg = config;
    if (!cfg) return;
    var tl = targetLang || cfg.targetLang || "zh-CN";

    // 同语言检测
    if (cfg.detectSameLang && pageLangIsSameAs(tl)) {
      window.LingyiOverlay.show({ title: "页面语言与目标语言相同，无需翻译", pct: 100 });
      setTimeout(function () { window.LingyiOverlay.hide(); }, 3000);
      return;
    }

    clearPendingPool();
    window.LingyiRenderer.restore();
    window.LingyiWalker.resetSeen();
    translated = false;
    busy = true;
    abort = false;
    try {
      var groups = window.LingyiWalker.collectGroups(window.LingyiWalker.getTarget(), {
        skipSeen: false,
        markSeen: true,
        skipTags: cfg.skipTags,
        filterSameLang: !!cfg.filterSameLang,
        targetLang: tl,
        minChars: cfg.minSegmentChars,
        containerSelector: pageContainerSelector()
      });
      var total = groups.length;
      if (!total) {
        window.LingyiOverlay.show({ title: "没有需要翻译的文本", pct: 100 });
        setTimeout(function () { window.LingyiOverlay.hide(); }, 1500);
        translated = true;
        return;
      }
      window.LingyiOverlay.show({ title: "正在翻译 " + total + " 段…", pct: 0, onCancel: function () { abort = true; } });

      if (cfg.translateTitle) {
        try {
          var t = document.title;
          if (t && isMeaningfulTitle(t)) {
            var tr = await chrome.runtime.sendMessage({ type: "translate-text", text: t, targetLang: tl, engine: cfg.engine, srcLang: pageLang() });
            if (tr && tr.ok && tr.text && tr.text !== t) document.title = tr.text;
          }
        } catch (e) { /* noop */ }
      }

      if (cfg.translateToBottom) {
        await translateChunks(groups, tl, function (done) {
          window.LingyiOverlay.setPct(Math.round((done / total) * 100), "正在翻译 " + done + "/" + total + "…");
        });
      } else {
        var topN = topPrefetch(groups, cfg.preTranslateChars);
        var vis = groups.filter(function (g) { return isNearViewport(g); });
        var first = mergeUnique(topN, vis);
        if (first.length) {
          await translateChunks(first, tl, function (done) {
            window.LingyiOverlay.setPct(Math.min(90, Math.round((done / total) * 100)), "翻译可见内容…");
          });
        }
        pendingPool = groups.filter(function (g) { return first.indexOf(g) < 0; });
        startPoolFlush();
      }
      translated = true;
      if (abort) {
        window.LingyiOverlay.show({ title: "已取消", pct: 100 });
      } else {
        window.LingyiOverlay.setPct(100, cfg.translateToBottom ? "翻译完成" : "已翻译可视区域，滚动继续翻译");
      }
      setTimeout(function () { window.LingyiOverlay.hide(); }, 1800);
    } catch (e) {
      window.LingyiOverlay.error(e.message);
    } finally {
      busy = false;
      abort = false;
    }
  }


  // ---------- 滚动补偿：批量渲染造成页面高度变化时，保持用户浏览位置稳定 ----------
  var scrollComp = { anchor: null, top0: 0 };

  function captureScrollAnchor() {
    scrollComp.anchor = null;
    if (!document.elementFromPoint) return;
    try {
      var el = document.elementFromPoint(Math.max(8, Math.round(window.innerWidth / 2)), Math.max(8, Math.round(window.innerHeight * 0.3)));
      if (el && el.closest && el.closest("[data-lingyi-skip],.lingyi-dst,.lingyi-dst-block,.lingyi-placeholder,.lingyi-img-overlay,.lingyi-img-btn")) el = null;
      if (el) {
        scrollComp.anchor = el;
        scrollComp.top0 = el.getBoundingClientRect().top;
      }
    } catch (e) { scrollComp.anchor = null; }
  }

  function compensateScroll() {
    var a = scrollComp.anchor;
    if (!a) return;
    scrollComp.anchor = null;
    if (!a.isConnected) return;
    var top1;
    try { top1 = a.getBoundingClientRect().top; } catch (e) { return; }
    var delta = top1 - scrollComp.top0;
    if (Math.abs(delta) < 1 || delta > 3000) return;
    window.scrollBy(0, delta);
  }

  // 分批翻译并逐批渲染（全页流式效果）；批次之间串行执行，避免动态内容 / 滚动翻译互相打断
  function translateChunks(list, tl, onProgress) {
    chunkQueue = chunkQueue.then(function () {
      return (async function () {
        var cfg = config;
        var chunkSize = Math.max(1, Number(cfg.batchSize) || 20);
        var done = 0;
        for (var i = 0; i < list.length; i += chunkSize) {
          if (abort) return done;
          var chunk = list.slice(i, i + chunkSize);
          for (var k = 0; k < chunk.length; k++) window.LingyiRenderer.addPlaceholder(chunk[k], cfg);
          var resp = null;
          try {
            resp = await chrome.runtime.sendMessage({
              type: "translate-batch",
              texts: chunk.map(function (g) { return g.text; }),
              targetLang: tl,
              engine: cfg.engine,
              srcLang: pageLang()
            });
          } catch (e) { /* tab closed */ }
          if (abort) return done; // 用户已按 Alt+A 关闭 / 恢复原文：丢弃迟到的批次，避免译文重新渲染
          if (!resp || !resp.ok) {
            for (var p = 0; p < chunk.length; p++) window.LingyiRenderer.removePlaceholder(chunk[p]);
            window.LingyiOverlay.error((resp && resp.error) || "翻译失败");
            return done;
          }
          if (resp.warning) toast("部分翻译失败：" + resp.warning);
          captureScrollAnchor();
          for (var j = 0; j < chunk.length; j++) {
            if (resp.items[j]) {
              chunk[j].dest = resp.items[j].dst;
              window.LingyiRenderer.render(chunk[j], cfg);
            } else {
              window.LingyiRenderer.removePlaceholder(chunk[j]);
            }
          }
          // 强制回流后按位移补偿，避免新插入的译文把当前阅读位置挤走
          if (document.body && document.body.offsetHeight !== undefined) void document.body.offsetHeight;
          compensateScroll();
          done += chunk.length;
          if (onProgress) onProgress(done);
        }
        return done;
      })().catch(function () { /* 单个批次失败不影响后续批次 */ });
    });
    return chunkQueue;
  }

  function restoreOriginal() {
    abort = true;
    if (retranslateTimer) { clearTimeout(retranslateTimer); retranslateTimer = null; }
    clearPendingPool();
    window.LingyiRenderer.restore();
    window.LingyiWalker.resetSeen();
    // Alt+A 关闭时立即关闭图片译文覆盖层
    if (window.LingyiImage && window.LingyiImage.closeAll) window.LingyiImage.closeAll();
    translated = false;
    busy = false;
    window.LingyiOverlay.show({ title: "已恢复原文", pct: 100 });
    setTimeout(function () { window.LingyiOverlay.hide(); }, 1500);
  }

  // ---------- 页面语言检测 ----------
  function baseLang(code) {
    return String(code || "").toLowerCase().split(/[-_]/)[0];
  }

  // 页面主语言（用于 Riva 等需要语言对标签的引擎；缺省按英文处理）
  function pageLang() {
    var l = document.documentElement.getAttribute("lang");
    if (l && l.trim()) return l.trim();
    return "en";
  }

  // 标题翻译判断：标题常含「·」「|」「-」等分隔符，比段落判断更宽松
  function isMeaningfulTitle(t) {
    if (!t) return false;
    var s = String(t).replace(/[\s·|｜\-—–_/\\[\]()（）【】「」"'“”‘’.,，。!！?？:：;；*~]+/g, "");
    if (s.length < 2) return false;
    if (/^(https?:\/\/|www\.)[^\s]+$/i.test(s)) return false;
    if (/^@[\w_.-]+$/.test(s)) return false;
    return true;
  }

  function pageLangIsSameAs(tl) {
    var htmlLang = document.documentElement.getAttribute("lang");
    if (!htmlLang) return false;
    var a = baseLang(htmlLang);
    var b = baseLang(tl);
    return !!a && a === b;
  }

  // ---------- 选中文本翻译（含输入框） ----------
  async function translateSelection() {
    var cfg = config;
    if (!cfg) return;
    var text = "";
    var rect = null;
    var ae = document.activeElement;
    if (ae && (ae.tagName === "INPUT" || ae.tagName === "TEXTAREA")) {
      var s0 = ae.selectionStart || 0;
      var s1 = ae.selectionEnd || 0;
      text = (ae.value || "").slice(s0, s1).trim();
      if (!text) { toast("请先在输入框内选中文本"); return; }
      try { rect = ae.getBoundingClientRect(); } catch (e) { rect = null; }
    } else {
      var sel = window.getSelection && window.getSelection();
      text = sel ? sel.toString().trim() : "";
      if (!text) { toast("请先选中要翻译的文本"); return; }
      if (sel.rangeCount) {
        try { rect = sel.getRangeAt(0).getBoundingClientRect(); } catch (e) { rect = null; }
      }
    }
    var reqId = "sel" + Date.now();
    var body = Stream.open(reqId, rect);
    body.textContent = "…";
    var engine = cfg.engine;
    var useStream = FREE.indexOf(engine) < 0 && !!cfg.streamEnabled;
    try {
      var resp = await chrome.runtime.sendMessage({
        type: "translate-text",
        text: text,
        targetLang: cfg.targetLang || "zh-CN",
        engine: engine,
        stream: useStream,
        reqId: reqId,
        srcLang: pageLang()
      });
      if (!useStream) {
        if (resp && resp.ok) body.textContent = resp.text;
        else body.textContent = "翻译失败：" + ((resp && resp.error) || "未知错误");
      }
    } catch (e) {
      body.textContent = "翻译失败：" + e.message;
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();