// 灵译 OCR worker 包装
// Tesseract 核心（leptonica）在图片缺少 DPI 信息时会向 stderr 输出
// "Estimating resolution as ..." 警告（走 console.error），对识别结果无影响。
// 先过滤该噪音，再加载真正的 Tesseract worker，避免被误认为报错。
(function () {
  var NOISE = /estimating resolution/i;
  var realLog = console.log.bind(console);
  var realWarn = console.warn.bind(console);
  var realError = console.error.bind(console);
  function filtered(fn) {
    return function () {
      var first = String(arguments[0] || "");
      if (NOISE.test(first)) return undefined;
      return fn.apply(console, arguments);
    };
  }
  console.log = filtered(realLog);
  console.warn = filtered(realWarn);
  console.error = filtered(realError);
})();
try {
  importScripts(chrome.runtime.getURL("lib/tesseract/worker.min.js"));
} catch (e) {
  console.error("[灵译 OCR] worker 加载失败", e);
  throw e;
}
