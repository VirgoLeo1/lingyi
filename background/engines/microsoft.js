// Microsoft 免费翻译引擎（逐条，edge auth token）
let msToken = null;
let msExpiry = 0;

async function fetchMsToken() {
  if (msToken && Date.now() < msExpiry) return msToken;
  const res = await fetch("https://edge.microsoft.com/translate/auth");
  if (!res.ok) throw new Error("MS token fail: " + res.status);
  msToken = await res.text();
  msExpiry = Date.now() + 9 * 60 * 1000;
  return msToken;
}

export async function translateOne(text, targetLang) {
  const src = String(text || "").trim();
  if (!src) return { text: "", srcLang: "" };
  try {
    const token = await fetchMsToken();
    const url = "https://api.cognitive.microsofttranslator.com/translate?api-version=3.0&to=" + encodeURIComponent(targetLang);
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": "Bearer " + token,
        "X-ClientTraceId": crypto.randomUUID()
      },
      body: JSON.stringify([{ Text: src }])
    });
    if (!res.ok) throw new Error("MS HTTP " + res.status);
    const data = await res.json();
    const item = data && data[0];
    const dst = item && item.translations && item.translations[0] && item.translations[0].text;
    const srcLang = (item && item.detectedLanguage && item.detectedLanguage.language) || "";
    return { text: dst || src, srcLang };
  } catch (e) {
    return { text: src, srcLang: "" };
  }
}