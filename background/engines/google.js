// Google 免费翻译引擎（逐条）
const ENDPOINTS = [
  (tl, q) => "https://translate.googleapis.com/translate_a/triple?client=gtx&sl=auto&tl=" + encodeURIComponent(tl) + "&q=" + encodeURIComponent(q),
  (tl, q) => "https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=" + encodeURIComponent(tl) + "&dt=t&q=" + encodeURIComponent(q) + "&ie=UTF-8&oe=UTF-8",
  (tl, q) => "https://clients5.google.com/translate_a/triple?client=dict-chrome-ex&sl=auto&tl=" + encodeURIComponent(tl) + "&q=" + encodeURIComponent(q)
];

export async function translateOne(text, targetLang) {
  const src = String(text || "").trim();
  if (!src) return { text: "", srcLang: "" };
  let lastErr = null;
  for (const makeUrl of ENDPOINTS) {
    try {
      const ctrl = new AbortController();
      const tid = setTimeout(() => ctrl.abort(), 12000);
      const res = await fetch(makeUrl(targetLang, src), { signal: ctrl.signal, mode: "cors" });
      clearTimeout(tid);
      if (!res.ok) { lastErr = new Error("HTTP " + res.status); continue; }
      const data = await res.json();
      const out = extract(data);
      if (out.text) return out;
      lastErr = new Error("empty translation");
    } catch (e) {
      lastErr = e;
    }
  }
  return { text: src, srcLang: "" };
}

function extract(data) {
  try {
    if (Array.isArray(data)) {
      if (Array.isArray(data[0]) && data[0].length) {
        const text = data[0].filter((s) => s && s[0]).map((s) => s[0]).join("");
        const srcLang = typeof data[2] === "string" ? data[2] : "";
        return { text, srcLang };
      }
      if (typeof data[0] === "string") return { text: data[0], srcLang: typeof data[2] === "string" ? data[2] : "" };
    }
  } catch (e) { /* ignore */ }
  return { text: "", srcLang: "" };
}