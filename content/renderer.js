// 灵译 — 渲染器：双语 / 纯翻译 + 样式继承 + 换行策略 + 加载占位 + 段落整段渲染
(function () {
  if (window.LingyiRenderer) return;

  var mode = "bilingual";
  var state = { spans: [], originals: new WeakMap() };
  // 段落/行内译文映射：重新翻译同一段（如 X「显示更多」展开）时先移除旧译文，避免叠加
  var blockSpanMap = new WeakMap(); // blockKey -> 块级译文元素
  var inlineSpanMap = new WeakMap(); // 首个文本节点 -> 行内译文元素

  // 页面骨架容器：默认不整段块级渲染（避免译文被插到页面底部），除非站点特调标记为段落容器
  var STRUCTURAL_TAGS = ["BODY", "HTML", "MAIN", "SECTION", "ARTICLE", "ASIDE", "HEADER", "FOOTER", "NAV", "FORM"];

  // 译文换行：
  // - none 不换行；always 按句 + 每句最大字符数换行
  // - smart：原文多行（诗句式）严格按原文行数分行；单段超过 wrapLongChars（默认 50）在标点后换行；
  //   其余长段落不强制换行
  function wrapTranslated(text, cfg, srcLines) {
    if (!text || !cfg) return text;
    var wrapMode = cfg.wrapMode || "smart";
    if (wrapMode === "none") return text;
    var maxChars = Number(cfg.wrapMaxChars) || 0;
    if (wrapMode === "always") {
      return wrapAlways(text, maxChars);
    }
    // 诗句式多行原文：译文按原文行数分行（必须）
    if (Array.isArray(srcLines) && isPoetryLines(srcLines)) {
      return wrapByOriginalLines(text, srcLines);
    }
    // 长段落（超过阈值）：在标点后换行
    var longChars = Number(cfg.wrapLongChars) || 50;
    if (text.length > longChars) {
      return breakLongSentence(text, Math.max(maxChars, Math.round(longChars * 0.6)));
    }
    return text;
  }

  // always 模式：按句拆分，每句超过最大字符数再断行
  function wrapAlways(text, maxChars) {
    var parts = splitSentences(text);
    var out = [];
    for (var i = 0; i < parts.length; i++) {
      var s = parts[i];
      if (!s || !s.trim()) continue;
      out.push(maxChars > 0 && s.length > maxChars ? breakLongSentence(s, maxChars) : s);
    }
    return out.join("\n");
  }

  // 诗句式判断：至少 2 行，平均行长短（≤40 字符）且无超长行（≤60）
  function isPoetryLines(lines) {
    if (!lines || lines.length < 2) return false;
    var total = 0, max = 0;
    for (var i = 0; i < lines.length; i++) {
      var len = (lines[i] || "").length;
      total += len;
      if (len > max) max = len;
    }
    var avg = total / lines.length;
    return avg <= 40 && max <= 60;
  }

  // 保护不可切分单元：⟦N⟧ 令牌（链接/艾特/话题/表情）与代理对（emoji 等）。
  // 先替换为单字符占位符，切分/断行时不会把令牌/emoji 拦腰截断，切完再恢复。
  function protectUnits(text) {
    var toks = [];
    var work = text.replace(/\u27e6\d+\u27e7/g, function (m) { toks.push(m); return "\u0001"; });
    var pairs = [];
    work = work.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, function (m) { pairs.push(m); return "\u0002"; });
    return { work: work, toks: toks, pairs: pairs };
  }
  function restoreUnits(arr, toks, pairs) {
    var ti = 0, pi = 0;
    for (var k = 0; k < arr.length; k++) {
      arr[k] = arr[k].replace(/\u0001/g, function () { return toks[ti++]; })
                     .replace(/\u0002/g, function () { return pairs[pi++]; });
    }
    return arr;
  }

  // 按原文各行的相对长度，把译文切成同样数量的行
  function wrapByOriginalLines(text, srcLines) {
    var n = srcLines.length;
    if (n <= 1) return text;
    var lens = [];
    var total = 0;
    for (var i = 0; i < n; i++) {
      var l = (srcLines[i] || "").length || 1;
      lens.push(l);
      total += l;
    }
    if (!total) total = n;
    var p = protectUnits(text);
    var work = p.work;
    var out = [];
    var pos = 0;
    for (var i = 0; i < n; i++) {
      var end;
      if (i === n - 1) {
        end = work.length;
      } else {
        var target = pos + Math.max(1, Math.round(work.length * lens[i] / total));
        end = sliceBoundary(work, pos, Math.min(target, work.length));
      }
      var seg = work.slice(pos, end).trim();
      if (seg) out.push(seg);
      pos = end;
    }
    return restoreUnits(out, p.toks, p.pairs).join("\n");
  }

  // 在接近 target 处找标点/空格断点；找不到则在 target 附近硬切（数字保护）
  function sliceBoundary(text, start, target) {
    if (target >= text.length - 1) return text.length;
    var cut = text.slice(0, target);
    var marks = [" ", "，", ",", "。", ".", "、", "；", ";", "：", ":", "！", "!", "？", "?"];
    var minFrom = Math.max(start, target - Math.max(8, Math.round((target - start) * 0.4)));
    for (var j = 0; j < marks.length; j++) {
      var at = cut.lastIndexOf(marks[j]);
      if (at >= minFrom && at > start) return at + 1;
    }
    var idx = target;
    while (idx > start && idx < text.length - 1 && /\d/.test(text[idx]) && /\d/.test(text[idx + 1] || "")) idx--;
    while (idx > start && idx < text.length - 1 && /\d/.test(text[idx - 1] || "") && /\d/.test(text[idx])) idx--;
    return Math.min(text.length, Math.max(start + 1, idx));
  }

  // 分句：不在小数（3.14）、缩写（e.g. / Mr.）中间断开
  var SENT_ABBR = /^(mr|mrs|ms|dr|st|vs|etc|fig|no|approx|jan|feb|mar|apr|jun|jul|aug|sep|oct|nov|dec|e\.g|i\.e)$/i;
  function splitSentences(text) {
    var out = [];
    var buf = "";
    var END = ["。", "！", "？", "!", "?", "；", ";"];
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      buf += c;
      var next = text[i + 1];
      var isEnd = END.indexOf(c) >= 0;
      if (!isEnd && c === ".") {
        var prevCh = text[i - 1] || "";
        var isDecimal = /\d/.test(prevCh) && /\d/.test(next || "");
        var wordStart = i - 1;
        while (wordStart > 0 && /[A-Za-z.]/.test(text[wordStart - 1])) wordStart--;
        var word = text.slice(wordStart, i).toLowerCase();
        var isAbbr = word.length <= 6 && SENT_ABBR.test(word);
        if (!isDecimal && !isAbbr && (next === undefined || /\s/.test(next))) isEnd = true;
      }
      if (isEnd) { out.push(buf); buf = ""; }
    }
    if (buf.trim()) out.push(buf);
    return out;
  }

  // 判断标点是否位于数字串内部（小数 / 千分位 / 负号-范围），是则不作为断行点
  function isInsideNumber(text, at) {
    var c = text[at];
    var prev = text[at - 1];
    var next = text[at + 1];
    if (c === "." || c === ",") return /\d/.test(prev || "") && /\d/.test(next || "");
    if (c === "-" || c === "\u2013") return /\d/.test(prev || "") && /\d/.test(next || "");
    return false;
  }

  function breakLongSentence(s, maxChars) {
    var p = protectUnits(s);
    var rest = p.work;
    var parts = [];
    while (rest.length > maxChars) {
      var cut = rest.slice(0, maxChars);
      var idx = -1;
      var marks = [" ", "，", ",", "、", "；", ";", "：", ":", "。", ".", "-", "—", "\u2013"];
      for (var j = 0; j < marks.length; j++) {
        var at = cut.lastIndexOf(marks[j]);
        if (at < maxChars * 0.4 || at === 0) continue;
        if (isInsideNumber(cut, at)) continue;
        idx = at;
        break;
      }
      if (idx < 0) {
        // 数字串保护：优先在完整数字串结束后断行，绝不在数字中间截断
        var numRe = /\d[\d,.\uFF0C\uFF0E-]*\d/g;
        var searchLen = Math.min(rest.length, maxChars * 2);
        var m, bestEnd = -1;
        while ((m = numRe.exec(rest.slice(0, searchLen))) !== null) {
          var end = m.index + m[0].length;
          if (end >= maxChars * 0.4 && (bestEnd < 0 || Math.abs(end - maxChars) < Math.abs(bestEnd - maxChars))) bestEnd = end;
        }
        if (bestEnd > 0) idx = bestEnd - 1;
      }
      if (idx < 0) {
        parts.push(cut);
        rest = rest.slice(maxChars);
      } else {
        parts.push(rest.slice(0, idx + 1));
        rest = rest.slice(idx + 1);
      }
    }
    if (rest) parts.push(rest);
    return restoreUnits(parts, p.toks, p.pairs).join("\n");
  }

  function computeStyle(sourceEl, cfg, isBlock) {
    var s = {
      display: isBlock ? "block" : "inline",
      whiteSpace: cfg.lineBreak || "pre-line",
      lineHeight: "inherit"
    };
    if (cfg.lineBreakMode === "nowrap") s.whiteSpace = "nowrap";
    else if (cfg.lineBreakMode === "normal") s.whiteSpace = "normal";
    var cs = null;
    if (sourceEl) { try { cs = getComputedStyle(sourceEl); } catch (e) { cs = null; } }
    if (cfg.styleInherit && cs) {
      // 过滤 transparent（无实际颜色时交给 CSS 继承，避免写入无效颜色）
      var inheritColor = cs.color;
      if (inheritColor && inheritColor !== "transparent" && inheritColor !== "rgba(0, 0, 0, 0)") {
        s.color = inheritColor;
      }
      s.fontSize = cs.fontSize;
      s.fontWeight = cs.fontWeight;
      s.fontFamily = cs.fontFamily;
      s.fontStyle = cs.fontStyle;
      s.lineHeight = cs.lineHeight;
    }
    if (cfg.color) s.color = cfg.color;
    if (cfg.fontSize) s.fontSize = cfg.fontSize;
    if (cfg.fontWeight) s.fontWeight = cfg.fontWeight;
    if (cfg.fontFamily) s.fontFamily = cfg.fontFamily;
    if (cfg.color || !cfg.styleInherit) s.color = s.color || cfg.color || "#546e7a";
    return s;
  }

  function applyStyle(el, s) {
    for (var k in s) {
      if (s[k] !== undefined && s[k] !== null && s[k] !== "") el.style[k] = s[k];
    }
  }

  // 取组内“正文样式”来源元素：优先第一个非链接文本节点的父元素（实际正文颜色/字号），
  // 回退到段落容器；避免把链接蓝等局部样式当成整段样式
  function styleSourceOf(group) {
    var nodes = group.nodes || [];
    for (var i = 0; i < nodes.length; i++) {
      var p = nodes[i].parentNode;
      if (p && p.nodeType === 1 && p.tagName !== "A") return p;
    }
    var bk = group.blockKey;
    if (bk && bk.nodeType === 1) {
      if (bk.tagName === "A" && bk.parentNode) return bk.parentNode;
      return bk;
    }
    return nodes[0] ? nodes[0].parentNode : null;
  }

  // 该组是否为独立段落：译文应作为整段块显示在原文下方（而不是行内插入英文之间）
  function isBlockGroup(group, cfg) {
    if (cfg && cfg.blockRender === false) return false;
    var bk = group.blockKey;
    if (!bk || bk.nodeType !== 1) return false;
    if (bk === document.body || bk === document.documentElement) return false;
    if (group.rootKey && bk === group.rootKey) return false;
    if (group.containerMatched) return true;
    if (STRUCTURAL_TAGS.indexOf(bk.tagName) >= 0) return false;
    return true;
  }

  // 小元素（按钮/徽标/短标签/侧栏窄列/单元格等）：双语模式下直接跳过、
  // 保持原文不插入任何译文，杜绝按钮错位 / 空白 / 竖排；纯翻译模式仍按替换式正常翻译
  function looksLikeControl(el) {
    if (!el || el.nodeType !== 1) return false;
    var tag = el.tagName;
    if (tag === "BUTTON" || tag === "INPUT" || tag === "SELECT" || tag === "OPTION") return true;
    var role = el.getAttribute && el.getAttribute("role");
    if (role === "button" || role === "tab" || role === "menuitem" || role === "menuitemcheckbox" ||
        role === "checkbox" || role === "radio" || role === "switch") return true;
    var cls = el.className;
    if (cls && /(^|\s)(btn|button|chip|pill|tag|badge|tab|menu-item|menuItem)([\s-]|$)/i.test(String(cls))) return true;
    return false;
  }

  function isCompactGroup(group) {
    // 优先看文本实际所在元素（按钮/徽标等）：blockKey 可能是宽容器（如工具栏），
    // 但文本所在的小元素才决定是否属于小控件
    var checks = [];
    var nodes = group.nodes || [];
    for (var i = 0; i < nodes.length; i++) {
      var p = nodes[i].parentNode;
      if (p && p.nodeType === 1) checks.push(p);
    }
    if (group.blockKey && group.blockKey.nodeType === 1) checks.push(group.blockKey);
    var hasMeasured = false;
    for (var j = 0; j < checks.length; j++) {
      var el = checks[j];
      if (!el.getBoundingClientRect) continue;
      // 控件形态（按钮/标签/徽标等）：直接判定为小控件
      if (looksLikeControl(el)) return true;
      try {
        var r = el.getBoundingClientRect();
        if (r.width > 0 || r.height > 0) hasMeasured = true;
        if (r.width > 0 && r.width <= 230 && r.height <= 90) return true;
        // 窄列（侧栏/工具栏/标签区）：高度可能较高，仍按小控件处理
        if (r.width > 0 && r.width <= 130 && r.height <= 240) return true;
      } catch (e) { /* noop */ }
    }
    // 全部候选都无实测尺寸（display:none / 尚未布局）：按小控件处理，避免插入译文破坏未知布局
    if (checks.length && !hasMeasured) return true;
    return false;
  }

  // 渲染方式：inline=译文行内紧跟原文文字后面（小控件 / 流动文本 / flex 行内段落）；
  // block=整段块级译文（正文段落下方）
  function parentBreaksOnBlock(bk) {
    if (!bk || !bk.parentNode || bk.parentNode.nodeType !== 1) return false;
    try {
      var cs = getComputedStyle(bk.parentNode);
      var d = cs.display;
      // flex 行容器 / grid 容器里插入块级 div 会变成新的一行/格子，破坏原布局；column 容器无碍
      if (d === "flex" || d === "inline-flex") return (cs.flexDirection || "row").indexOf("column") < 0;
      if (d === "grid" || d === "inline-grid") return true;
    } catch (e) { /* noop */ }
    return false;
  }
  function renderKind(group, cfg) {
    var block = isBlockGroup(group, cfg);
    if (!block) return "inline";
    // 小控件（按钮/徽标/侧栏项/单元格等）：译文行内紧跟原文，放在文字后面
    if (isCompactGroup(group)) return "inline";
    // 站点特调段落（如 X 推文整段）：即使父容器是 column flex 也整段块级显示
    if (!group.containerMatched && parentBreaksOnBlock(group.blockKey)) return "inline";
    return "block";
  }

  // 译文中的链接 / 艾特 / 话题 / 表情令牌还原：链接重建为可点击 <a>，表情原样放回
  function applyDestWithLinks(el, dest, tokens) {
    if (!tokens || !tokens.length) { el.textContent = dest; return; }
    var re = /\u27e6(\d+)\u27e7/g;
    var m, last = 0;
    while ((m = re.exec(dest)) !== null) {
      if (m.index > last) el.appendChild(document.createTextNode(dest.slice(last, m.index)));
      var tok = tokens[Number(m[1])];
      if (tok && tok.link) {
        var a = document.createElement("a");
        a.href = tok.link.href || "#";
        a.textContent = tok.link.text;
        a.setAttribute("data-lingyi-skip", "1");
        el.appendChild(a);
      } else if (tok && tok.emoji) {
        el.appendChild(document.createTextNode(tok.emoji));
      } else {
        el.appendChild(document.createTextNode(m[0]));
      }
      last = re.lastIndex;
    }
    if (last < dest.length) el.appendChild(document.createTextNode(dest.slice(last)));
  }

  // 按原文混排样式分段渲染译文：引擎保留的 \n 将译文分成与原文一致的行，
  // 每行继承对应原文片段的字号/字重/颜色；行数不匹配时回退整段统一样式
  function fillDestStyled(el, dest, runLines, group, cfg, baseStyle) {
    var runs = group.runs || [];
    if (runLines && runLines.length === runs.length && runs.length > 1) {
      for (var i = 0; i < runLines.length; i++) {
        var lineText = String(runLines[i] || "").trim();
        if (!lineText) continue;
        var lineSpan = document.createElement("span");
        var st = {};
        for (var k in baseStyle) st[k] = baseStyle[k];
        var r = runs[i];
        if (r) {
          if (r.fontSize && !cfg.fontSize) st.fontSize = r.fontSize;
          if (r.fontWeight && !cfg.fontWeight) st.fontWeight = r.fontWeight;
          if (r.fontStyle && !cfg.fontStyle) st.fontStyle = r.fontStyle;
          if (r.color && !cfg.color) st.color = r.color;
        }
        applyStyle(lineSpan, st);
        applyDestWithLinks(lineSpan, lineText, group.tokens);
        el.appendChild(lineSpan);
        if (i < runLines.length - 1) el.appendChild(document.createTextNode("\n"));
      }
      return;
    }
    applyDestWithLinks(el, dest, group.tokens);
  }

  // 相对锚点插入：块级插到段落容器之后/之前，行内插到最后/首个文本节点之后/之前
  function insertRelative(anchor, cfg, el) {
    if (!anchor || !anchor.parentNode) return false;
    if (cfg.translationFirst) {
      anchor.parentNode.insertBefore(el, anchor);
    } else if (anchor.nextSibling) {
      anchor.parentNode.insertBefore(el, anchor.nextSibling);
    } else {
      anchor.parentNode.appendChild(el);
    }
    return true;
  }

  window.LingyiRenderer = {
    setMode: function (m) { mode = m === "replace" ? "replace" : "bilingual"; },
    getMode: function () { return mode; },

    removePlaceholder: function (group) {
      if (group._placeholder && group._placeholder.parentNode) {
        group._placeholder.parentNode.removeChild(group._placeholder);
      }
      group._placeholder = null;
    },

    addPlaceholder: function (group, cfg) {
      if (group._placeholder) return group._placeholder;
      var style = (cfg && cfg.loadingStyle) || "none";
      if (style === "none") return null;
      var kind = renderKind(group, cfg);
      // 小控件与流动文本：行内占位紧跟原文；正文段落：块级占位
      var block = kind === "block";
      var anchorEl = block ? group.blockKey : group.nodes[0];
      if (!anchorEl || !anchorEl.parentNode) return null;
      var el = document.createElement(block ? "div" : "span");
      el.className = "lingyi-placeholder lingyi-loading-" + style + (block ? " lingyi-dst-block" : "");
      el.setAttribute("data-lingyi-skip", "1");
      if (style === "dots") el.textContent = "…";
      else if (style === "blink") el.textContent = "翻译中";
      insertRelative(anchorEl, cfg, el);
      group._placeholder = el;
      return el;
    },

    render: function (group, cfg) {
      if (!group || !group.nodes || !group.nodes.length) return;
      // 先移除加载占位：即使译文与原文相同（同语言/无法翻译），也不残留加载动画
      this.removePlaceholder(group);
      if (group.dest === undefined || group.dest === null || group.dest === group.text) return;
      cfg = cfg || {};
      var first = group.nodes[0];
      var last = group.nodes[group.nodes.length - 1];
      if (!first || !first.parentNode || !last || !last.parentNode) return;
      var kind = renderKind(group, cfg);
      // 样式来源元素：行内译文取文本父元素（继承控件/句子样式），整段取段落容器
      var styleEl = kind === "inline" ? first.parentNode : styleSourceOf(group);
      // 组内混排不同样式：优先用引擎保留的 \n 分行并逐行继承样式；行数不匹配再走换行策略
      var runs = group.runs || [];
      var dest = String(group.dest);
      var runLines = null;
      if (cfg.styleInherit && runs.length > 1) {
        var runParts = dest.split("\n");
        if (runParts.length === runs.length) runLines = runParts;
      }
      if (!runLines) dest = wrapTranslated(dest, cfg, group.lines);
      var clean = dest.replace(/\s+/g, "");

      if (mode === "bilingual") {
        var baseStyle = computeStyle(styleEl, cfg, kind === "block");
        var span = document.createElement(kind === "block" ? "div" : "span");
        span.className = kind === "block" ? "lingyi-dst lingyi-dst-block" : "lingyi-dst";
        span.setAttribute("data-lingyi-skip", "1");
        span.setAttribute("dir", "auto");
        fillDestStyled(span, dest, runLines, group, cfg, baseStyle);
        applyStyle(span, baseStyle);
        if (kind === "block") {
          // 块级短译文（≤8 字符）标记单行：窄容器里也不会一字一行竖排
          if (clean.length <= 8) span.setAttribute("data-short", "1");
        } else if (clean.length <= 12) {
          span.style.whiteSpace = "nowrap"; // 行内短译文保持单行，窄列不竖排
        }
        // 重新翻译同一段时，先移除旧译文（X 点击「显示更多」等场景）
        var prevSpan;
        if (kind === "block") {
          prevSpan = blockSpanMap.get(group.blockKey);
          if (prevSpan && prevSpan.parentNode) prevSpan.parentNode.removeChild(prevSpan);
        } else {
          prevSpan = inlineSpanMap.get(first);
          if (prevSpan && prevSpan.parentNode) prevSpan.parentNode.removeChild(prevSpan);
        }
        var anchor = kind === "block" ? group.blockKey : (cfg.translationFirst ? first : last);
        if (!insertRelative(anchor, cfg, span)) {
          // 段落容器已被移除（SPA 刷新）：退回行内插入
          if (last.nextSibling) last.parentNode.insertBefore(span, last.nextSibling);
          else last.parentNode.appendChild(span);
        }
        if (kind === "block") blockSpanMap.set(group.blockKey, span);
        else inlineSpanMap.set(first, span);
        state.spans.push(span);
      } else {
        for (var j = 0; j < group.nodes.length; j++) {
          var n = group.nodes[j];
          if (!state.originals.has(n)) state.originals.set(n, n.nodeValue || "");
          n.nodeValue = "";
        }
        var prev2 = inlineSpanMap.get(first);
        if (prev2 && prev2.parentNode) prev2.parentNode.removeChild(prev2);
        var span2 = document.createElement("span");
        span2.className = "lingyi-replace";
        span2.setAttribute("data-lingyi-skip", "1");
        span2.setAttribute("data-lingyi-orig", "1");
        fillDestStyled(span2, dest, runLines, group, cfg, computeStyle(styleEl, cfg, false));
        applyStyle(span2, computeStyle(styleEl, cfg, false));
        first.parentNode.insertBefore(span2, first);
        inlineSpanMap.set(first, span2);
        state.spans.push(span2);
      }
    },

    updateDest: function (group, dest, cfg) {
      if (!group || !group.nodes || !group.nodes.length) return;
      cfg = cfg || {};
      var kind = renderKind(group, cfg);
      function set(el) {
        if (!el) return;
        while (el.childNodes && el.childNodes.length) el.removeChild(el.childNodes[0]);
        var d = wrapTranslated(String(dest), cfg, group.lines);
        applyDestWithLinks(el, d, group.tokens);
        var c = d.replace(/\s+/g, "");
        if (el.classList.contains("lingyi-dst-block")) {
          if (c.length <= 8) el.setAttribute("data-short", "1");
          else el.removeAttribute("data-short");
        } else {
          if (c.length <= 12) el.style.whiteSpace = "nowrap";
          else el.style.whiteSpace = "";
        }
      }
      if (kind === "block" && group.blockKey) {
        var sib = group.blockKey.nextSibling;
        while (sib && sib.nodeType !== 1) sib = sib.nextSibling;
        if (sib && sib.classList && sib.classList.contains("lingyi-dst-block")) { set(sib); return; }
      }
      var last = group.nodes[group.nodes.length - 1];
      if (last && last.nextSibling && last.nextSibling.classList && last.nextSibling.classList.contains("lingyi-dst")) {
        set(last.nextSibling);
      }
    },

    restore: function () {
      for (var i = 0; i < state.spans.length; i++) {
        var sp = state.spans[i];
        if (sp && sp.parentNode) sp.parentNode.removeChild(sp);
      }
      state.spans = [];
      blockSpanMap = new WeakMap();
      inlineSpanMap = new WeakMap();
      document.querySelectorAll(".lingyi-placeholder").forEach(function (el) { el.remove(); });
      var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      var node;
      while ((node = walker.nextNode())) {
        if (state.originals.has(node)) {
          node.nodeValue = state.originals.get(node);
        }
      }
      state.originals = new WeakMap();
    },

    hasRendered: function () { return state.spans.length > 0; }
  };
})();