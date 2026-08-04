// 多模态图片翻译：将图片发给视觉模型，返回 [{text,x,y,w,h}]（百分比坐标）
import { getPreset } from "./ai.js";

const VISION_PROMPT = (targetLang) =>
  "You are an image translation engine. Transcribe the text visible in this image, then translate it into " + targetLang + ". " +
  "Return ONLY a JSON array, each item: {\"text\":\"translated text\",\"x\":0,\"y\":0,\"w\":0,\"h\":0} where x/y is the top-left corner " +
  "and w/h the width/height of the text block, as percentages (0-100) of the image dimensions. " +
  "Preserve the reading order (top to bottom, left to right). No markdown, no extra text.";

function mimeOf(dataUrl) {
  const m = /^data:([^;]+);base64,/.exec(dataUrl || "");
  return m ? m[1] : "image/png";
}

function base64Of(dataUrl) {
  const m = /^data:[^;]+;base64,(.*)$/s.exec(dataUrl || "");
  return m ? m[1] : "";
}

export async function translateImage(dataUrl, presetId, targetLang) {
  const preset = await getPreset(presetId);
  if (!preset.apiKey) throw new Error("请先在设置中配置 " + presetId + " 的 API Key");
  const prompt = VISION_PROMPT(targetLang);
  let raw = "";
  if (preset.kind === "gemini") {
    raw = await geminiVision(preset, prompt, dataUrl);
  } else if (preset.kind === "claude") {
    raw = await claudeVision(preset, prompt, dataUrl);
  } else {
    raw = await openaiVision(preset, prompt, dataUrl);
  }
  return parseBlocks(raw);
}

async function openaiVision(preset, prompt, dataUrl) {
  const base = (preset.baseURL || "").replace(/\/+$/, "");
  const path = preset.path && preset.path.startsWith("/") ? preset.path : "/chat/completions";
  const headers = { "Content-Type": "application/json", "Authorization": "Bearer " + preset.apiKey };
  if (preset.extraHeaders) {
    try { for (const [k, v] of Object.entries(JSON.parse(preset.extraHeaders))) headers[k] = String(v); } catch (e) { /* noop */ }
  }
  const res = await fetch(base + path, {
    method: "POST",
    headers,
    body: JSON.stringify({
      model: preset.model,
      temperature: preset.temperature || 0,
      messages: [{
        role: "user",
        content: [
          { type: "text", text: prompt },
          { type: "image_url", image_url: { url: dataUrl } }
        ]
      }]
    })
  });
  if (!res.ok) throw new Error("Vision HTTP " + res.status);
  const data = await res.json();
  return (data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || "";
}

async function geminiVision(preset, prompt, dataUrl) {
  const base = (preset.baseURL || "").replace(/\/+$/, "");
  const model = preset.model || "gemini-2.0-flash";
  const url = base + "/models/" + encodeURIComponent(model) + ":generateContent?key=" + encodeURIComponent(preset.apiKey);
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{
        parts: [
          { text: prompt },
          { inline_data: { mime_type: mimeOf(dataUrl), data: base64Of(dataUrl) } }
        ]
      }],
      generationConfig: { temperature: preset.temperature || 0 }
    })
  });
  if (!res.ok) throw new Error("Gemini Vision HTTP " + res.status);
  const data = await res.json();
  return (data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts && data.candidates[0].content.parts.map((p) => p.text || "").join("")) || "";
}

async function claudeVision(preset, prompt, dataUrl) {
  const base = (preset.baseURL || "").replace(/\/+$/, "");
  const url = base.includes("/v1") ? base + "/messages" : base + "/v1/messages";
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": preset.apiKey,
      "anthropic-version": "2023-06-01"
    },
    body: JSON.stringify({
      model: preset.model,
      max_tokens: 4096,
      messages: [{
        role: "user",
        content: [
          { type: "text", text: prompt },
          { type: "image", source: { type: "base64", media_type: mimeOf(dataUrl), data: base64Of(dataUrl) } }
        ]
      }]
    })
  });
  if (!res.ok) throw new Error("Claude Vision HTTP " + res.status);
  const data = await res.json();
  return (data.content && data.content[0] && data.content[0].text) || "";
}

function parseBlocks(raw) {
  let s = String(raw || "").trim();
  s = s.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    const arr = JSON.parse(s);
    if (Array.isArray(arr)) {
      return arr
        .filter((b) => b && b.text)
        .map((b) => ({
          text: String(b.text),
          x: clampNum(b.x, 0, 100),
          y: clampNum(b.y, 0, 100),
          w: clampNum(b.w, 1, 100),
          h: clampNum(b.h, 1, 100)
        }));
    }
  } catch (e) { /* fall through */ }
  // 兜底：无法解析 JSON 时把全文当一整块
  return [{ text: s, x: 0, y: 0, w: 100, h: 20 }];
}

function clampNum(v, min, max) {
  const n = Number(v);
  if (!isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}