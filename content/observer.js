// 灵译 — 动态内容观察器（自动翻译新增文本）
(function () {
  if (window.LingyiObserver) return;
  var obs = null;
  var pending = false;
  var callback = null;
  var opts = {};
  var target = null;

  window.LingyiObserver = {
    start: function (cb, o) {
      callback = cb;
      opts = o || {};
      if (obs) return;
      target = document.body || document.documentElement;
      obs = new MutationObserver(function () {
        if (pending) return;
        pending = true;
        setTimeout(function () {
          pending = false;
          if (!document.body) return;
          var groups = window.LingyiWalker.collectGroups(window.LingyiWalker.getTarget(), {
            skipSeen: true,
            markSeen: true,
            skipTags: opts.skipTags,
            filterSameLang: !!opts.filterSameLang,
            targetLang: opts.targetLang,
            minChars: opts.minChars,
            containerSelector: opts.containerSelector
          });
          if (groups.length && callback) callback(groups);
        }, 700);
      });
      obs.observe(target, { childList: true, subtree: true, characterData: true });
    },
    stop: function () {
      if (obs) { obs.disconnect(); obs = null; }
    },
    restart: function () {
      this.stop();
      if (callback) {
        var cb = callback;
        var o = opts;
        setTimeout(function () { window.LingyiObserver.start(cb, o); }, 50);
      }
    }
  };
})();