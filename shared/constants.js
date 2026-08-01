// 灵译 Lingual AI — shared constants

export const LANGUAGES = [
  { code: "zh-CN", label: "简体中文" },
  { code: "zh-TW", label: "繁體中文" },
  { code: "en", label: "English" },
  { code: "ja", label: "日本語" },
  { code: "ko", label: "한국어" },
  { code: "fr", label: "Français" },
  { code: "de", label: "Deutsch" },
  { code: "es", label: "Español" },
  { code: "pt", label: "Português" },
  { code: "it", label: "Italiano" },
  { code: "ru", label: "Русский" },
  { code: "ar", label: "العربية" },
  { code: "th", label: "ไทย" },
  { code: "vi", label: "Tiếng Việt" },
  { code: "id", label: "Bahasa Indonesia" },
  { code: "hi", label: "हिन्दी" },
  { code: "tr", label: "Türkçe" },
  { code: "nl", label: "Nederlands" },
  { code: "pl", label: "Polski" },
  { code: "uk", label: "Українська" },
  { code: "cs", label: "Čeština" },
  { code: "sv", label: "Svenska" },
  { code: "da", label: "Dansk" },
  { code: "fi", label: "Suomi" },
  { code: "el", label: "Ελληνικά" },
  { code: "he", label: "עברית" },
  { code: "ms", label: "Bahasa Melayu" },
  { code: "bn", label: "বাংলা" },
  { code: "ur", label: "اردو" }
];

export const FREE_ENGINES = ["google", "microsoft"];

export const ENGINE_PRESETS = {
  google: { id: "google", label: "Google（免费）", kind: "free", needsKey: false },
  microsoft: { id: "microsoft", label: "Microsoft（免费）", kind: "free", needsKey: false },
  openai: { id: "openai", label: "OpenAI", kind: "openai", needsKey: true, baseURL: "https://api.openai.com/v1", model: "gpt-4o-mini", apiKey: "", temperature: 0 },
  claude: { id: "claude", label: "Anthropic Claude", kind: "claude", needsKey: true, baseURL: "https://api.anthropic.com/v1", model: "claude-3-5-sonnet-20241022", apiKey: "", temperature: 0 },
  gemini: { id: "gemini", label: "Google Gemini", kind: "gemini", needsKey: true, baseURL: "https://generativelanguage.googleapis.com/v1beta", model: "gemini-2.0-flash", apiKey: "", temperature: 0 },
  deepseek: { id: "deepseek", label: "DeepSeek", kind: "openai", needsKey: true, baseURL: "https://api.deepseek.com/v1", model: "deepseek-chat", apiKey: "", temperature: 0 },
  qwen: { id: "qwen", label: "通义千问 Qwen", kind: "openai", needsKey: true, baseURL: "https://dashscope.aliyuncs.com/compatible-mode/v1", model: "qwen-plus", apiKey: "", temperature: 0 },
  ernie: { id: "ernie", label: "百度文心 Ernie", kind: "openai", needsKey: true, baseURL: "https://qianfan.baidubce.com/v2", model: "ernie-4.0-8k", apiKey: "", temperature: 0 },
  moonshot: { id: "moonshot", label: "Moonshot Kimi", kind: "openai", needsKey: true, baseURL: "https://api.moonshot.cn/v1", model: "moonshot-v1-8k", apiKey: "", temperature: 0 },
  nvidia: { id: "nvidia", label: "NVIDIA NIM", kind: "openai", needsKey: true, baseURL: "https://integrate.api.nvidia.com/v1", model: "nvidia/riva-translate-4b-instruct-v2", apiKey: "", temperature: 0 },
  custom: { id: "custom", label: "自定义 Custom", kind: "openai", needsKey: true, baseURL: "", model: "", apiKey: "", temperature: 0, extraHeaders: "", path: "/chat/completions" }
};

export const AI_PRESETS_DEFAULT = Object.fromEntries(
  Object.entries(ENGINE_PRESETS)
    .filter(([, p]) => p.needsKey)
    .map(([id, p]) => [id, {
      id, kind: p.kind,
      baseURL: p.baseURL || "",
      model: p.model || "",
      apiKey: "",
      temperature: p.temperature || 0,
      extraHeaders: "",
      path: p.path || "/chat/completions"
    }])
);

export const DEFAULT_CONFIG = {
  version: 1,
  engine: "google",
  targetLang: "zh-CN",
  autoLang: true,
  renderMode: "bilingual",
  blockRender: true,
  autoTranslate: false,
  filterSameLang: true,
  skipTags: ["CODE", "KBD", "SAMP", "VAR", "SCRIPT", "STYLE", "NOSCRIPT", "TEXTAREA", "INPUT", "SELECT", "OPTION", "PRE"],
  aiPresets: AI_PRESETS_DEFAULT,
  // 自动翻译（插件开启时所有页面自动翻译）
  autoTranslateAll: true,
  // 全页流式翻译设置
  concurrency: 4,
  batchSize: 20,
  maxBatchChars: 3000,
  streamEnabled: true,
  streamDelay: 20,
  cacheEnabled: true,
  cacheTTL: 1000 * 60 * 60 * 24 * 30,
  // 段落过滤与边看边译
  minSegmentChars: 2,
  preTranslateChars: 3000,
  translateToBottom: false,
  detectSameLang: false,
  translateTitle: true,
  // 译文换行 / 排版
  translationFirst: false,
  wrapMode: "smart",
  wrapMaxChars: 24,
  // 长段落换行阈值：超过该字符数的段落才在标点后换行
  wrapLongChars: 50,
  loadingStyle: "dots",
  // 区域与右键菜单
  translateAllRegions: false,
  translateSidebar: false,
  enableContextMenus: true,
  ctxPage: true,
  ctxSelection: true,
  ctxInput: true,
  ctxImage: true,
  ctxSite: true,
  // 样式配置
  styleInherit: true,
  fontSize: "",
  fontWeight: "",
  color: "",
  fontFamily: "",
  lineBreak: "pre-line",
  lineBreakMode: "auto",
  // 网站偏好（总是翻译 / 从不翻译）
  siteAlways: [],
  siteNever: [],
  // 图片翻译
  imageMode: "ocr",
  ocrLangs: "eng+chi_sim",
  ocrWorkerPath: "",
  ocrCorePath: "",
  ocrLangPath: "",
  imgFontScale: 0.5,
  imgCoverBg: "rgba(0,0,0,0.82)",
  imgCoverColor: "#ffffff",
  // 图片缩小 / 滑出屏幕 / 被隐藏时自动关闭译文覆盖层
  imgAutoClose: true,
};

export function cloneDefaults() {
  return JSON.parse(JSON.stringify(DEFAULT_CONFIG));
}