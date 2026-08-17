// 灵译 — popup 控制器（新版）
const LANGUAGES = [
  ["zh-CN", "简体中文"], ["zh-TW", "繁體中文"], ["en", "English"], ["ja", "日本語"], ["ko", "한국어"],
  ["fr", "Français"], ["de", "Deutsch"], ["es", "Español"], ["pt", "Português"], ["it", "Italiano"],
  ["ru", "Русский"], ["ar", "العربية"], ["th", "ไทย"], ["vi", "Tiếng Việt"], ["id", "Bahasa Indonesia"],
  ["hi", "हिन्दी"], ["tr", "Türkçe"], ["nl", "Nederlands"], ["pl", "Polski"], ["uk", "Українська"]
];
const ENGINES = [
  ["google", "Google（免费）"], ["microsoft", "Microsoft（免费）"],
  ["openai", "OpenAI"], ["claude", "Claude"], ["gemini", "Gemini"],
  ["deepseek", "DeepSeek"], ["qwen", "通义千问"], ["ernie", "百度文心"],
  ["moonshot", "Moonshot Kimi"], ["nvidia", "NVIDIA NIM"], ["custom", "自定义"]
];

let config = null;
let host = "";
let pageTranslated = false;
const $ = (id) => document.getElementById(id);

function send(msg) {
  return chrome.runtime.sendMessage(msg).catch(() => null);
}
async function getTab() {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  return tabs[0] || null;
}
async function sendToTab(msg) {
  const tab = await getTab();
  if (!tab || !tab.id) return null;
  try { return await chrome.tabs.sendMessage(tab.id, msg); } catch (e) { return null; }
}

function initSelects() {
  $("targetLang").innerHTML = LANGUAGES.map(([v, l]) => `<option value="${v}">${l}</option>`).join("");
  $("engine").innerHTML = ENGINES.map(([v, l]) => `<option value="${v}">${l}</option>`).join("");
}

function renderButton() {
  const btn = $("translateNow");
  const textEl = btn.querySelector(".btn-text");
  if (pageTranslated) {
    if (textEl) textEl.textContent = "显示原文";
    btn.classList.remove("btn-main");
    btn.classList.add("btn-restore");
  } else {
    if (textEl) textEl.textContent = "立即翻译";
    btn.classList.remove("btn-restore");
    btn.classList.add("btn-main");
  }
}

function applyState() {
  if (!config) return;
  $("targetLang").value = config.targetLang || "zh-CN";
  $("engine").value = config.engine || "google";
  $("masterToggle").checked = !!pageTranslated;

  document.querySelectorAll(".seg-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.mode === (config.renderMode || "bilingual"));
  });

  const engineName = ENGINES.find(([v]) => v === config.engine);
  const langName = LANGUAGES.find(([v]) => v === config.targetLang);
  $("popStatus").textContent = (engineName ? engineName[1] : config.engine) + " · " + (langName ? langName[1] : config.targetLang);

  const auto = config.autoTranslateAll !== false || config.autoTranslate ? " · 全局自动翻译开" : "";
  $("popFoot").innerHTML = host
    ? `<span class="foot-text"><b>${host.replace(/[<>&"]/g, "")}</b>${auto}</span>`
    : `<span class="foot-text">未检测到页面</span>`;

  const always = (config.siteAlways || []).some((h) => host === h || host.endsWith("." + h));
  const never = (config.siteNever || []).some((h) => host === h || host.endsWith("." + h));
  $("siteAlways").classList.toggle("active", !!always);
  $("siteNever").classList.toggle("active", !!never);
  renderButton();
}

async function init() {
  initSelects();
  config = (await send({ type: "get-config" }))?.config || null;
  if (!config) {
    const st = await send({ type: "get-state" });
    if (st) config = st;
  }
  const tab = await getTab();
  if (tab && tab.url) {
    try { host = new URL(tab.url).hostname; } catch (e) { host = ""; }
  }
  const pageState = await sendToTab({ type: "get-page-state" });
  pageTranslated = !!(pageState && pageState.translated);
  applyState();

  $("masterToggle").addEventListener("change", async (e) => {
    if (e.target.checked) {
      await sendToTab({ type: "start-translate" });
      pageTranslated = true;
    } else {
      await sendToTab({ type: "restore" });
      pageTranslated = false;
    }
    applyState();
  });

  $("targetLang").addEventListener("change", async (e) => {
    await send({ type: "set-config", config: { targetLang: e.target.value } });
    config.targetLang = e.target.value;
    applyState();
  });

  $("engine").addEventListener("change", async (e) => {
    await send({ type: "set-config", config: { engine: e.target.value } });
    config.engine = e.target.value;
    applyState();
  });

  document.querySelectorAll(".seg-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const mode = btn.dataset.mode;
      await send({ type: "set-config", config: { renderMode: mode } });
      if (config) config.renderMode = mode;
      await sendToTab({ type: "set-render-mode", mode: mode });
      applyState();
    });
  });

  $("translateNow").addEventListener("click", async () => {
    if (pageTranslated) {
      await sendToTab({ type: "restore" });
      pageTranslated = false;
    } else {
      await sendToTab({ type: "start-translate" });
      pageTranslated = true;
    }
    applyState();
  });

  $("openOptions").addEventListener("click", () => {
    chrome.runtime.openOptionsPage();
    window.close();
  });

  $("siteAlways").addEventListener("click", async () => {
    if (!host) return;
    await send({ type: "site-set", action: "always", host });
    config = (await send({ type: "get-config" }))?.config || config;
    applyState();
    await sendToTab({ type: "start-translate" });
    pageTranslated = true;
    applyState();
  });

  $("siteNever").addEventListener("click", async () => {
    if (!host) return;
    await send({ type: "site-set", action: "never", host });
    config = (await send({ type: "get-config" }))?.config || config;
    applyState();
    await sendToTab({ type: "restore" });
    pageTranslated = false;
    applyState();
  });
}

init();