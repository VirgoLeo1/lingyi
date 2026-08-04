// 灵译 — 文本节点收集 / 分组 / 目标语言过滤
(function () {
  if (window.LingyiWalker) return;

  var targetRoot = null;
  var seen = new WeakMap();
  // 英文月份名单（用于日期识别，避免把 "page 42" 之类的普通文本误判为日期）
  var DATE_MONTH_RE = new RegExp(
    "(?:January|February|March|April|May|June|July|August|September|October|November|December|" +
    "Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)", "i"); // 文本节点 -> 最近一次已收集的文本值（内容变化后允许重新收集）
  var skipTagSet = null;
  var extraSkipSelectors = [];

  function scriptOf(text) {
    var counts = { cjk: 0, kana: 0, korean: 0, latin: 0, cyrillic: 0, arabic: 0, thai: 0, devanagari: 0, other: 0 };
    for (var i = 0; i < text.length; i++) {
      var c = text.codePointAt(i);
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
    var best = "other", max = 0;
    for (var k in counts) { if (counts[k] > max) { max = counts[k]; best = k; } }
    return best;
  }

  function normLang(code) { return String(code || "").toLowerCase().replace("_", "-"); }

  window.LingyiWalker = {
    setTarget: function (el) { targetRoot = el; },
    getTarget: function () { return targetRoot || document.body; },
    setSkipSelectors: function (list) { extraSkipSelectors = Array.isArray(list) ? list : []; },
    resetSeen: function () { seen = new WeakMap(); },

    isLikelyTargetLang: function (text, targetLang) {
      var lang = normLang(targetLang);
      var script = scriptOf(text);
      var latinTargets = ["en", "fr", "de", "es", "pt", "it", "nl", "pl", "sv", "da", "fi", "cs", "tr", "id", "ms", "vi"];
      if (lang === "zh-cn" || lang === "zh-tw" || lang === "zh") return script === "cjk";
      if (lang === "ja") return script === "kana" || script === "cjk";
      if (lang === "ko") return script === "korean";
      if (lang === "ru" || lang === "uk") return script === "cyrillic";
      if (lang === "ar") return script === "arabic";
      if (lang === "th") return script === "thai";
      if (lang === "hi") return script === "devanagari";
      if (latinTargets.indexOf(lang) >= 0) return script === "latin";
      return false;
    },

    // 纯日期 / 时间文本无需翻译（如 2024-06-15、June 15, 2024、6月15日、12:30 PM）
    isDateText: function (text) {
      var t = String(text || "").trim();
      if (!t) return false;
      if (/^\d{3,4}$/.test(t)) return true; // 纯年份 / 4 位数字
      if (/^\d{1,4}([-\/.]\d{1,4}){1,2}$/.test(t)) return true; // 数字日期：2024-06-15 / 6/15 / 15.06.2024
      if (/^\d{4}-\d{1,2}-\d{1,2}[T ]\d{1,2}:\d{2}/.test(t)) return true; // ISO 时间戳
      if (/^\d{1,4}年\d{1,2}月(\d{1,2}日)?$/.test(t)) return true; // 2024年6月15日 / 2024年6月
      if (/^\d{1,2}月\d{1,2}日$/.test(t)) return true; // 6月15日
      if (new RegExp("^" + DATE_MONTH_RE.source + "\\s+\\d{1,2}(st|nd|rd|th)?(\\s*,?\\s*\\d{4})?$", "i").test(t)) return true; // June 15, 2024 / Jun 15 / June 15th
      if (new RegExp("^\\d{1,2}(st|nd|rd|th)?\\s+" + DATE_MONTH_RE.source + "(\\s*,?\\s*\\d{4})?$", "i").test(t)) return true; // 15 June 2024
      if (/^(\d{1,2}:\d{2}(:\d{2})?|上午\d{1,2}:\d{2}|下午\d{1,2}:\d{2})(\s*(AM|PM))?$/i.test(t)) return true; // 12:30 / 14:05:30 / 12:30 PM
      return false;
    },

    isMeaningful: function (text, minChars) {
      if (!text) return false;
      var min = Number(minChars) || 2;
      if (text.length < min) return false;
            if (/^(https?:\/\/|www\.)[^\s]+$/i.test(text)) return false;
      if (/^@[\w_.-]+$/.test(text)) return false;
      if (/^#[\w_-]+$/.test(text)) return false;
      var alpha = 0;
      for (var i = 0; i < text.length; i++) {
        var c = text.charCodeAt(i);
        if ((c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c >= 128) alpha++;
      }
      if (alpha / text.length < 0.5) return false;
      return true;
    },

    isSkippable: function (el) {
      if (!el || el.nodeType !== 1) return false;
      if (el.getAttribute && el.getAttribute("data-lingyi-skip") === "1") return true;
      if (el.closest && el.closest("[data-lingyi-skip],.lingyi-dst,.lingyi-replace,.lingyi-img-overlay,.lingyi-panel")) return true;
      if (skipTagSet && skipTagSet.has(el.tagName)) return true;
      if (el.getAttribute && el.getAttribute("aria-hidden") === "true") return true;
      if (el.getAttribute && el.getAttribute("translate") === "no") return true;
      if (el.getAttribute && (el.getAttribute("contenteditable") === "true" || el.getAttribute("role") === "textbox")) return true;
      for (var i = 0; i < extraSkipSelectors.length; i++) {
        if (el.matches && el.matches(extraSkipSelectors[i])) return true;
      }
      return false;
    },

    isInline: function (el) {
      try {
        var d = getComputedStyle(el).display;
        return d === "inline" || d === "inline-block" || d === "inline-flex";
      } catch (e) { return false; }
    },

    collectGroups: function (root, opts) {
      opts = opts || {};
      root = root || targetRoot || document.body;
      if (!root) return [];
      if (!skipTagSet) {
        skipTagSet = new Set((opts.skipTags || ["CODE", "KBD", "SAMP", "VAR", "SCRIPT", "STYLE", "NOSCRIPT", "TEXTAREA", "INPUT", "SELECT", "OPTION", "PRE"]).map(function (t) { return String(t).toUpperCase(); }));
      }
      var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
        acceptNode: function (node) {
          var parent = node.parentNode;
          if (window.LingyiWalker.isSkippable(parent)) return NodeFilter.FILTER_REJECT;
          if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_ACCEPT;
        }
      });
      // 分组键：最近块级祖先（段落整体合并，避免译文散插在行内片段之间）
      var keyCache = new Map();
      var containerMatchedMap = new WeakMap();
      function blockKeyOf(el) {
        if (!el) return root;
        if (keyCache.has(el)) return keyCache.get(el);
        // 站点特调：文本属于某个“段落容器”（如 X 的 tweetText）时，整段作为一个段落，
        // 多行 / 多个行内片段都会合并为同一组，译文可整体显示在原文下方
        if (opts.containerSelector) {
          try {
            var cont = el.closest ? el.closest(opts.containerSelector) : null;
            if (cont && cont !== document.body) {
              keyCache.set(el, cont);
              containerMatchedMap.set(cont, true);
              return cont;
            }
          } catch (e) { /* 无效选择器：忽略 */ }
        }
        var curEl = el;
        while (curEl && curEl.nodeType === 1 && curEl !== root && curEl !== document.body) {
          var d;
          try { d = getComputedStyle(curEl).display; } catch (e) { d = "block"; }
          if (d !== "inline" && d !== "inline-block" && d !== "inline-flex") {
            keyCache.set(el, curEl);
            return curEl;
          }
          curEl = curEl.parentNode;
        }
        var res = (curEl && curEl.nodeType === 1) ? curEl : root;
        keyCache.set(el, res);
        return res;
      }
      var groups = [];
      var cur = null;
      var node;
      // 链接 / 艾特 / 话题（<a href>）：提取为占位令牌，译文里重建可点击链接，原文功能保留
      var linkProcessed = new WeakSet();
      function nearestLink(node) {
        var el = node && node.parentNode;
        while (el && el.nodeType === 1 && el !== document.body && el !== document.documentElement) {
          if (el.tagName === "A" && el.getAttribute && el.getAttribute("href")) return el;
          el = el.parentNode;
        }
        return null;
      }
      function collectAnchorTexts(el, arr) {
        for (var i = 0; i < el.childNodes.length; i++) {
          var ch = el.childNodes[i];
          if (ch.nodeType === 3) arr.push(ch);
          else if (ch.nodeType === 1) collectAnchorTexts(ch, arr);
        }
      }
      // 表情 / 图标：提取为占位令牌，翻译后原样放回，避免被翻译引擎改动或丢失
      var EMOJI_RUN = /[\p{Extended_Pictographic}\uFE0F\u200D]+/gu;
      // 组内样式运行：按文本节点父元素的计算样式（字号|字重）划分，
      // 混排不同样式的段落（小字注释、加粗等）在译文中分行并各自继承样式
      var runCache = new Map();
      function runInfoOf(el) {
        if (!el || el.nodeType !== 1) return { key: "", fontSize: "", fontWeight: "", fontStyle: "", color: "" };
        if (runCache.has(el)) return runCache.get(el);
        var info = { key: "", fontSize: "", fontWeight: "", fontStyle: "", color: "" };
        try {
          var cs = getComputedStyle(el);
          info.fontSize = cs.fontSize;
          info.fontWeight = cs.fontWeight;
          info.fontStyle = cs.fontStyle;
          var col = cs.color;
          info.color = (col === "transparent" || col === "rgba(0, 0, 0, 0)") ? "" : col;
          info.key = info.fontSize + "|" + info.fontWeight;
        } catch (e) { /* 计算样式不可用：视为同一运行 */ }
        runCache.set(el, info);
        return info;
      }
      // 裸链接（未包裹在 <a> 中的缩略网址）：提取为可点击令牌，缩略显示文本原样保留、不被翻译引擎改动
      var URL_RUN = /(https?:\/\/[^\s<>"'()]+|www\.[^\s<>"'()]+|(?:[a-z0-9-]+\.)+(?:com|org|net|io|co|ai|me|tv|info|xyz|dev|app|edu|gov|ru|cn|jp|uk|de|fr|es|it|us|ca|au)(?:\/[^\s<>"'()]*)?)/gi;
      function addToken(cur, tok) {
        var token = "\u27e6" + cur.tokens.length + "\u27e7";
        cur.tokens.push(tok);
        cur.text += (cur.text ? " " : "") + token;
      }
      function appendNodeText(cur, raw) {
        var parts = String(raw).split(EMOJI_RUN);
        var emoji = String(raw).match(EMOJI_RUN) || [];
        for (var i = 0; i < parts.length; i++) {
          var seg = parts[i].replace(/\s+/g, " ").trim();
          if (seg) {
            var urlParts = seg.split(URL_RUN);
            for (var u = 0; u < urlParts.length; u++) {
              var piece = urlParts[u];
              if (u % 2 === 1 && piece) {
                var href = String(piece).replace(/[.,;:!?)\]}]+$/, "");
                if (/^www\./i.test(href)) href = "https://" + href;
                addToken(cur, { link: { href: href, text: piece } });
              } else if (piece) {
                cur.text += (cur.text ? " " : "") + piece;
                cur.realChars = true;
              }
            }
          }
          if (i < emoji.length && emoji[i]) {
            addToken(cur, { emoji: emoji[i] });
          }
        }
      }
      function newGroup(bk, parent) {
        return { nodes: [], text: "", block: parent || bk, blockKey: bk, rootKey: root, containerMatched: containerMatchedMap.has(bk), tokens: [], realChars: false, runs: [], lastRunKey: null };
      }
      function ensureGroup(bk, parent) {
        if (!cur || cur.blockKey !== bk) {
          cur = newGroup(bk, parent);
          groups.push(cur);
        }
        if (!cur.rect) {
          try { cur.rect = (bk && bk.getBoundingClientRect) ? bk.getBoundingClientRect() : null; } catch (e) { cur.rect = null; }
        }
        return cur;
      }
      while ((node = walker.nextNode())) {
        if (opts.skipSeen && seen.get(node) === node.nodeValue) continue;
        var parent = node.parentNode;
        var linkEl = nearestLink(node);
        if (linkEl) {
          if (linkProcessed.has(linkEl)) continue;
          linkProcessed.add(linkEl);
          var linkText = (linkEl.textContent || "").replace(/\s+/g, " ").trim();
          if (!linkText) continue;
          var lbk = blockKeyOf(linkEl);
          ensureGroup(lbk, parent);
          var linkHref = (linkEl.href && String(linkEl.href)) || (linkEl.getAttribute && linkEl.getAttribute("href")) || "";
          var ltoken = "\u27e6" + cur.tokens.length + "\u27e7";
          cur.tokens.push({ link: { href: linkHref, text: linkText } });
          cur.text += (cur.text ? " " : "") + ltoken;
          collectAnchorTexts(linkEl, cur.nodes);
          continue;
        }
        var text = (node.nodeValue || "").replace(/\s+/g, " ").trim();
        if (!text) continue;
        if (!window.LingyiWalker.isMeaningful(text, opts.minChars)) continue;
        var bk = blockKeyOf(parent);
        var run = runInfoOf(parent);
        ensureGroup(bk, parent);
        // 组内混排不同样式时插入换行：译文按 \n 分行、每行继承对应原文样式
        if (cur.text && cur.lastRunKey !== null && run.key !== cur.lastRunKey) cur.text += "\n";
        cur.lastRunKey = run.key;
        if (!cur.runs.length || cur.runs[cur.runs.length - 1].key !== run.key) cur.runs.push(run);
        cur.nodes.push(node);
        appendNodeText(cur, node.nodeValue);
      }
      // 相邻“行包装器”组兜底合并：当站点段落容器（containerSelector）匹配不到时，
      // 同一容器内逐行显示的块级 span（如 X 多行推文）仍会合并为整段，
      // 译文整体显示在整段之后，避免英文行与译文行穿插
      var SEMANTIC_BLOCK_RE = /^(P|LI|H1|H2|H3|H4|H5|H6|BLOCKQUOTE|TD|TH|DT|DD|PRE|FIGURE|FIGCAPTION|LABEL|LEGEND|CAPTION|SUMMARY|TR|UL|OL|DL|TABLE)$/;
      var lineWrapCache = new WeakMap();
      function displayOf(el) {
        try { return getComputedStyle(el).display; } catch (e) { return "block"; }
      }
      function isLineWrapper(el) {
        if (!el || el.nodeType !== 1) return false;
        if (lineWrapCache.has(el)) return lineWrapCache.get(el);
        var res = false;
        if (!SEMANTIC_BLOCK_RE.test(el.tagName)) {
          var tid = el.getAttribute && el.getAttribute("data-testid");
          var notContainer = !(el.tagName === "DIV" && (tid === "tweetText" || tid === "UserDescription"));
          if (notContainer) {
            var hasBlockChild = false;
            var child = el.firstElementChild;
            while (child) {
              var d = displayOf(child);
              if (d !== "inline" && d !== "inline-block" && d !== "inline-flex") { hasBlockChild = true; break; }
              child = child.nextElementSibling;
            }
            res = !hasBlockChild;
          }
        }
        lineWrapCache.set(el, res);
        return res;
      }
      function canMergeLineGroups(a, b) {
        var ak = a.blockKey, bk = b.blockKey;
        if (!ak || !bk || ak === bk) return false;
        if (ak.parentNode !== bk.parentNode) return false;
        if (!isLineWrapper(ak) || !isLineWrapper(bk)) return false;
        // 相邻兄弟（中间只允许空白文本）
        var n = ak.nextSibling;
        while (n && n.nodeType === 3 && !(n.nodeValue || "").trim()) n = n.nextSibling;
        if (n !== bk) return false;
        // 每行文本不宜过长（X 的推文行通常较短；真正的大段落不算“行”）
        var aLen = 0, bLen = 0;
        try { aLen = (ak.textContent || "").replace(/\s+/g, " ").trim().length; } catch (e) { aLen = 0; }
        try { bLen = (bk.textContent || "").replace(/\s+/g, " ").trim().length; } catch (e) { bLen = 0; }
        if (aLen > 200 || bLen > 200) return false;
        // 父容器所有子元素都必须是行内或行包装器（避免把多条独立短段落误合并）
        var parent = ak.parentNode;
        if (!parent || parent.nodeType !== 1) return false;
        var child = parent.firstElementChild;
        while (child) {
          var d = displayOf(child);
          if (d !== "inline" && d !== "inline-block" && d !== "inline-flex" && !isLineWrapper(child)) return false;
          child = child.nextElementSibling;
        }
        // 几何：两行垂直紧邻且高度接近单行（布局未就绪时跳过该约束）
        var ra = null, rb = null;
        try { ra = ak.getBoundingClientRect ? ak.getBoundingClientRect() : null; } catch (e) { ra = null; }
        try { rb = bk.getBoundingClientRect ? bk.getBoundingClientRect() : null; } catch (e) { rb = null; }
        if (ra && rb && (ra.height > 0 || rb.height > 0)) {
          if (rb.top - ra.bottom > 8 || ra.height > 76 || rb.height > 76) return false;
        }
        return true;
      }
      var mergedGroups = [];
      for (var i = 0; i < groups.length; i++) {
        var g = groups[i];
        var prev = mergedGroups[mergedGroups.length - 1];
        if (prev && canMergeLineGroups(prev, g)) {
          prev.nodes = prev.nodes.concat(g.nodes);
          prev.realChars = prev.realChars || g.realChars;
          prev.runs = (prev.runs || []).concat(g.runs || []);
          prev.lastRunKey = g.lastRunKey;
          if (g.tokens && g.tokens.length) {
            var tbase = (prev.tokens || []).length;
            for (var ti = 0; ti < g.tokens.length; ti++) {
              g.text = g.text.split("\u27e6" + ti + "\u27e7").join("\u27e6" + (tbase + ti) + "\u27e7");
            }
            prev.tokens = (prev.tokens || []).concat(g.tokens);
          }
          prev.text += " " + g.text;
          prev.blockKey = g.blockKey;
          prev.containerMatched = prev.containerMatched || g.containerMatched;
        } else {
          mergedGroups.push(g);
        }
      }
      groups = mergedGroups;

      // 依据原文重建行结构：节点前有 <br>、文本含换行符、同一容器内相邻的块级行包装器都视为新行
      // （X 多行推文 / 诗句式内容在译文中按原文行数分行显示）
      function computeGroupLines(g) {
        var nodes = g.nodes || [];
        var lines = [];
        var buf = "";
        function flush() { if (buf) { lines.push(buf); buf = ""; } }
        var prev = null;
        for (var i = 0; i < nodes.length; i++) {
          var n = nodes[i];
          var raw = n.nodeValue || "";
          var boundary = false;
          if (prev) {
            var sib = n.previousSibling;
            while (sib && sib.nodeType === 3 && !(sib.nodeValue || "").trim()) sib = sib.previousSibling;
            if (sib && sib.nodeType === 1 && sib.tagName === "BR") boundary = true;
            if (/[\n\r]$/.test(prev.nodeValue || "") || /^[\n\r]/.test(raw)) boundary = true;
            var pa = prev.parentNode, pb = n.parentNode;
            if (pa && pb && pa !== pb && pa.parentNode === pb.parentNode) {
              var dp = displayOf(pa);
              if (dp !== "inline" && dp !== "inline-block" && dp !== "inline-flex") boundary = true;
            }
          }
          var parts = raw.split(/[\n\r]+/);
          for (var k = 0; k < parts.length; k++) {
            var seg = (parts[k] || "").replace(/\s+/g, " ").trim();
            if (!seg) continue;
            if (boundary && k === 0) { flush(); boundary = false; }
            buf += (buf ? " " : "") + seg;
          }
          prev = n;
        }
        flush();
        return lines;
      }

      var out = [];
      for (var i = 0; i < groups.length; i++) {
        var g = groups[i];
        if (!g.realChars) continue; // 纯链接 / 纯图标：无需翻译
        if (!window.LingyiWalker.isMeaningful(g.text, opts.minChars)) continue;
        if (window.LingyiWalker.isDateText(g.text)) continue; // 日期/时间无需翻译
        if (opts.filterSameLang && opts.targetLang && window.LingyiWalker.isLikelyTargetLang(g.text, opts.targetLang)) continue;
        g.lines = computeGroupLines(g);
        if (opts.markSeen) {
          for (var j = 0; j < g.nodes.length; j++) seen.set(g.nodes[j], g.nodes[j].nodeValue);
        }
        out.push(g);
      }
      return out;
    },

    seenNode: function (node) { return !!node && seen.get(node) === node.nodeValue; },
    markNode: function (node) { if (node) seen.set(node, node.nodeValue); }
  };
})();