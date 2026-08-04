// 灵译 — 设置页控制器
import { getConfig, setConfig, clearCache } from "../shared/store.js";
import { ENGINE_PRESETS, AI_PRESETS_DEFAULT, LANGUAGES, cloneDefaults } from "../shared/constants.js";

const $ = (id) => document.getElementById(id);
let config = null;

const ICON = {
  general: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h10M18 8h2M4 16h4M12 16h8"/><circle cx="16" cy="8" r="2"/><circle cx="10" cy="16" r="2"/></svg>',
  auto: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2 4.5 13.5H11L9.5 22 19 10h-6.5L13 2z"/></svg>',
  engines: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="7" y="7" width="10" height="10" rx="2"/><rect x="11" y="11" width="2" height="2"/><path d="M9 3v4M15 3v4M9 17v4M15 17v4M3 9h4M3 15h4M17 9h4M17 15h4"/></svg>',
  stream: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12h4l3-7 4 14 3-7h4"/></svg>',
  style: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20 10 4h4l6 16M9.5 13h5"/></svg>',
  regions: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 9v12"/></svg>',
  sites: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18"/></svg>',
  image: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m4 18 5-5 3 3 4-4 4 4"/></svg>',
  data: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/></svg>'
};
const NAV = [
  ["general", "通用", ICON.general], ["auto", "自动翻译", ICON.auto], ["engines", "AI 平台", ICON.engines],
  ["stream", "流式/性能", ICON.stream], ["style", "译文样式", ICON.style], ["regions", "区域/菜单", ICON.regions],
  ["sites", "网站偏好", ICON.sites], ["image", "图片翻译", ICON.image], ["data", "数据", ICON.data]
];

function buildNav() {
  const nav = $("optNav");
  nav.innerHTML = NAV.map(([id, label, icon]) => `<a data-nav="${id}">${icon}<span>${label}</span></a>`).join("");
  nav.querySelectorAll("a").forEach((a) => {
    a.addEventListener("click", () => {
      document.querySelector(`[data-sec="${a.dataset.nav}"]`).scrollIntoView({ behavior: "smooth" });
    });
  });
}

function showSavebar() {
  const bar = $("savebar");
  bar.classList.add("show");
  clearTimeout(showSavebar._t);
  showSavebar._t = setTimeout(() => bar.classList.remove("show"), 1500);
}

async function save() {
  config = await setConfig(config);
  showSavebar();
  try { await chrome.runtime.sendMessage({ type: "rebuild-menus" }); } catch (e) { /* noop */ }
}

function fillSelects() {
  $("cfg-engine").innerHTML = Object.values(ENGINE_PRESETS)
    .map((p) => `<option value="${p.id}">${p.label}${p.needsKey ? "（需 Key）" : ""}</option>`)
    .join("");
  $("cfg-targetLang").innerHTML = LANGUAGES.map((l) => `<option value="${l.code}">${l.label}</option>`).join("");
}

  // 样式继承开启时，隐藏字号/粗细/颜色/字体覆盖项
  function syncStyleInherit() {
    var on = !!config.styleInherit;
    document.querySelectorAll(".style-override").forEach(function (el) {
      el.style.display = on ? "none" : "";
    });
  }

// Riva 目标语言兼容提示：he/ms/bn/ur 不在 Riva v2 官方支持列表内
function updateRivaHint() {
  const hint = $("cfg-targetLang-hint");
  if (!hint) return;
  const engine = (config && config.engine) || "google";
  const preset = (config && config.aiPresets && config.aiPresets[engine]) || AI_PRESETS_DEFAULT[engine];
  const isRiva = engine === "nvidia" || (preset && preset.model && /riva/i.test(preset.model));
  const tgt = (config && config.targetLang) || "zh-CN";
  const unsupported = ["he", "ms", "bn", "ur"];
  if (isRiva && unsupported.includes(tgt)) {
    const label = (LANGUAGES.find((l) => l.code === tgt) || {}).label || tgt;
    hint.textContent = "⚠ NVIDIA Riva v2 不支持目标语言「" + label + "」（希伯来语 he、马来语 ms、孟加拉语 bn、乌尔都语 ur 均不支持）。请更换目标语言，或改用其他翻译引擎。";
    hint.style.display = "";
  } else {
    hint.style.display = "none";
  }
}

function bindGenericControls() {
  document.querySelectorAll("[data-cfg]").forEach((el) => {
    const key = el.dataset.cfg;
    if (el.type === "checkbox") {
      el.checked = !!config[key];
    } else if (el.type === "color") {
      el.value = config[key] || el.dataset.default || "#546e7a";
    } else {
      el.value = config[key] !== undefined && config[key] !== null ? config[key] : "";
    }
    el.addEventListener("change", async () => {
      if (el.type === "checkbox") {
        config[key] = el.checked;
      } else if (key === "siteAlways" || key === "siteNever") {
        config[key] = el.value.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
      } else if (el.type === "number") {
        config[key] = Number(el.value);
      } else if (el.type === "color") {
        config[key] = el.value;
      } else {
        config[key] = el.value;
      }
      await save();
      if (key === "styleInherit") syncStyleInherit();
    });
  });
}

function engineField(label, field, value, id, type) {
  type = type || "text";
  const inputType = type === "password" ? "password" : type;
  const numAttr = type === "number" ? ' min="0" max="1" step="0.1"' : "";
  return `
    <label class="ctl">
      <span>${label}</span>
      <input type="${inputType}"${numAttr} data-engine="${id}" data-field="${field}" value="${esc(value)}">
    </label>
  `;
}

function esc(v) {
  return String(v === undefined || v === null ? "" : v).replace(/"/g, "&quot;");
}

function renderEngines() {
  const box = $("engineCards");
  box.innerHTML = "";
  for (const id of Object.keys(AI_PRESETS_DEFAULT)) {
    const preset = { ...AI_PRESETS_DEFAULT[id], ...((config.aiPresets && config.aiPresets[id]) || {}) };
    const card = document.createElement("div");
    card.className = "engine-card";
    card.innerHTML = `
      <div class="engine-head">
        <span class="name">${ENGINE_PRESETS[id] ? ENGINE_PRESETS[id].label : id}</span>
        <span class="badge">${preset.kind}</span>
        <button class="test-btn" data-test="${id}">测试连接</button>
      </div>
      <div class="engine-grid">
        ${engineField("接口地址 baseURL", "baseURL", preset.baseURL, id)}
        ${engineField("模型 model", "model", preset.model, id)}
        ${engineField("API Key", "apiKey", preset.apiKey, id, "password")}
        ${id === "custom" ? engineField("请求路径（默认 /chat/completions）", "path", preset.path, id) : ""}
        ${id === "custom" ? engineField("额外请求头 JSON（可选）", "extraHeaders", preset.extraHeaders, id) : ""}
        ${engineField("温度 temperature", "temperature", preset.temperature, id, "number")}
      </div>
      ${id === "nvidia" ? '<div class="engine-note">Riva 是 NMT 模型：翻译时自动使用「源语言-目标语言」语言对标签（如 en-zh-cn）。v2 官方支持英语及 36 种语言；目标语言为希伯来语/马来语/孟加拉语/乌尔都语（he/ms/bn/ur）时不受支持，请改用其他引擎。</div>' : ""}
      <div class="engine-msg" id="emsg-${id}"></div>
    `;
    box.appendChild(card);
  }
  box.querySelectorAll("input[data-engine]").forEach((input) => {
    input.addEventListener("change", async () => {
      const id = input.dataset.engine;
      const f = input.dataset.field;
      const val = input.type === "number" ? Number(input.value) : input.value;
      config.aiPresets = config.aiPresets || {};
      config.aiPresets[id] = { ...(config.aiPresets[id] || {}), [f]: val };
      await save();
    });
  });
  box.querySelectorAll(".test-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.dataset.test;
      const msg = $("emsg-" + id);
      msg.textContent = "测试中…";
      msg.className = "engine-msg";
      const r = await chrome.runtime.sendMessage({ type: "test-engine", presetId: id });
      msg.textContent = (r && r.message) || "无响应";
      msg.className = "engine-msg " + (r && r.ok ? "ok" : "fail");
    });
  });
}

function bindDataActions() {
  $("btnExport").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(config, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "lingyi-config.json";
    a.click();
    URL.revokeObjectURL(url);
    $("dataMsg").textContent = "已导出配置";
  });
  $("btnImport").addEventListener("click", () => $("fileImport").click());
  $("fileImport").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      config = await setConfig(parsed);
      $("dataMsg").textContent = "已导入配置";
      location.reload();
    } catch (err) {
      $("dataMsg").textContent = "导入失败：" + err.message;
    }
  });
  $("btnClearCache").addEventListener("click", async () => {
    await clearCache();
    $("dataMsg").textContent = "翻译缓存已清空";
  });
  $("btnReset").addEventListener("click", async () => {
    if (!confirm("确定恢复默认设置？所有 AI Key 将被清除。")) return;
    await setConfig(cloneDefaults());
    location.reload();
  });
}

async function init() {
  buildNav();
  fillSelects();
  config = await getConfig();
  bindGenericControls();
  syncStyleInherit();
  updateRivaHint();
  ["engine", "targetLang"].forEach((key) => {
    const el = document.querySelector('[data-cfg="' + key + '"]');
    if (el) el.addEventListener("change", updateRivaHint);
  });
  renderEngines();
  bindDataActions();
  // 滚动高亮导航
  const sections = [...document.querySelectorAll(".card")];
  const links = document.querySelectorAll(".opt-nav a");
  const io = new IntersectionObserver((entries) => {
    const vis = entries.filter((en) => en.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
    if (vis[0]) {
      const id = vis[0].target.dataset.sec;
      links.forEach((a) => a.classList.toggle("active", a.dataset.nav === id));
    }
  }, { rootMargin: "-40% 0px -55% 0px" });
  sections.forEach((s) => io.observe(s));
}

init();