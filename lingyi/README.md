# 灵译 Lingual AI

> 多引擎网页翻译浏览器扩展（Chrome / Edge，Manifest V3）。免费引擎零配置，AI 平台支持批量与流式翻译；附带图片翻译（本地 OCR / AI 多模态）。
> Multi-engine web page translation extension for Chrome / Edge (Manifest V3). Free engines work out of the box; AI platforms support batch & streaming translation, plus image translation (local OCR / AI multimodal).

## 功能对照

| 功能 | 说明 |
| --- | --- |
| 多引擎聚合 | Google / Microsoft（免费，无需 Key）+ OpenAI / Claude / Gemini / DeepSeek / Qwen / Ernie / Moonshot / NVIDIA / Custom（OpenAI 兼容），共 11 个平台 |
| 免费引擎逐条 / AI 批量 | Google/Microsoft 逐条并发请求；AI 平台按 JSON 数组批量翻译，自动去重并缓存 |
| 全页流式翻译 | 页面按段分批翻译、逐批渲染；设置里可调「一次性翻译长度（段/批）」与「每批最大字符数」；AI 引擎对选中文本支持逐字 SSE 流式 |
| 自动更新 | 页面处于翻译状态时，DOM 变化（滚动加载/异步内容/展开更多按钮）自动增量翻译新段落，同一段落内容更新（如 X「显示更多」）会重新翻译并替换旧译文；动态内容同样执行目标语言过滤；在工具栏切换目标语言/平台/显示模式后，已翻译页面自动按新设置重新翻译 |
| 全局自动翻译 | 默认「所有页面自动翻译」：进入任意网页即翻译；可在设置中关闭，改为仅对「总是翻译」网站生效 |
| 边看边译 | 默认只翻译可视区域 + 页面顶部预取字符（可配置），并向视口下方多预译约 2.2 屏减少滚动等待；滚动时按当前位置重新计算段落坐标，继续翻译新进入视口的内容；批量渲染后自动补偿滚动位置，快速滚动到底部时已翻译内容不会把当前阅读位置挤走；可选「立即翻译到底部」 |
| 精细设置 | 段落最少字符数、译文在先、智能换行（跟随原文多行分行 + 超过 50 字符在标点后换行，数字/小数/千分位自动保护，链接/表情令牌不被切断）/ 总是换行 / 不换行、加载占位样式（圆点/闪烁/骨架屏）、同语言检测、标题翻译、区域/侧边栏开关、可配置右键菜单（含输入框场景） |
| 目标语言过滤 | 自动跳过已经是目标语言的段落（按文字系统判断，Google 引擎额外用服务端检测），跳过时不显示加载动画，避免同语言内容空转 |
| 双语 / 纯翻译 | 双语（原文+译文）或纯翻译（替换原文），快捷键 Alt+Q 切换 |
| 段落整段译文 | 双语模式下，独立段落的译文整段显示在原文下方（译文块），不会散插进原文行内；长段落的多行/行内片段自动合并为整段，译文完整继承原文颜色/字号/字体；短段落同样整段显示；小控件（按钮/标签等）译文行内紧跟原文。原文中的链接 / @艾特 / #话题 会在译文中重建为可点击链接，点击行为与原链接一致 |
| 样式继承 | 译文默认继承原文 color / font-size / font-weight / font-family；开启后设置页自动隐藏字号/粗细/颜色/字体覆盖项，关闭后可单独覆盖 |
| 网站偏好 | 工具栏「总是翻译此网站 / 从不翻译此网站」按钮 + 右键菜单，双列表互斥 |
| 图片翻译 | 鼠标悬停图片右上角出现「译」按钮；OCR 模式用本地 Tesseract（内置 eng/chi_sim，离线可用）；多模态模式调用 AI 视觉模型，译文覆盖在原文位置；按钮/覆盖层/加载提示不会混入页面翻译 |
| 快捷键 | Alt+A 开关全页翻译，Alt+Q 切换双语/纯翻译 |
| 状态栏 | 页面右上角悬浮翻译进度条，可拖拽、可取消 |
| X/Twitter 特调 | x.com / twitter.com 只翻译主时间线内容，自动跳过侧栏、按钮、搜索框、导航、纯 @句柄/链接/emoji 等 UI 噪声；推文按 `tweetText` 段落容器整段分组（匹配不到时按逐行块自动合并兜底），译文整体显示在每条推文原文下方，样式继承原文；推文中的链接 / 艾特 / 话题在译文中保持可点击，表情原样保留 |

## 安装

1. 打开 `chrome://extensions`（Edge 为 `edge://extensions`），开启「开发者模式」。
2. 点击「加载已解压的扩展程序」，选择本仓库目录。
3. 打开任意网页，点击工具栏「灵译」图标，选择目标语言与平台，点「立即翻译」。

> 发布到 Chrome 商店 / Edge 商店时，请自行准备商店物料（图标、截图、隐私政策页等）。

## 下载

- [源代码 ZIP](https://github.com/VirgoLeo1/lingyi/archive/refs/tags/v1.4.0.zip)
- [源代码 TAR.GZ](https://github.com/VirgoLeo1/lingyi/archive/refs/tags/v1.4.0.tar.gz)

## 使用

- 工具栏弹窗：顶部开关只反映当前页面真实翻译状态（不会自动拨动），翻译默认随「所有页面自动翻译」开启；页面已翻译时「立即翻译」变为「显示原文」，一键恢复。
- 右键菜单：翻译本页 / 翻译选中文本（含输入框内选中）/ 翻译此图片 / 总是翻译此网站 / 从不翻译此网站；菜单项可在设置中按场景开关。
- 默认行为：进入页面自动翻译可视区域（顶部预取字符直接可见），滚动时增量翻译；在弹窗切换语言/平台/模式后页面自动重翻。
- 快捷键：`Alt+A` 开关全页翻译；`Alt+Q` 切换显示模式。
- 选中文本后右键「翻译选中文本」会弹出流式翻译面板。

## AI 平台配置

打开「设置 → AI 平台」，为需要的平台填写 API Key（可改 baseURL / model）。免费平台 Google / Microsoft 无需配置。

- OpenAI 系（OpenAI / DeepSeek / Qwen / Ernie / Moonshot / NVIDIA / Custom）走 OpenAI 兼容 `/chat/completions` 接口。
- Claude / Gemini 走官方接口。
- 多模态图片翻译使用当前「翻译平台」对应的 AI（需支持视觉的模型，如 gpt-4o / gemini-2.0-flash / claude-3-5-sonnet）。

## 图片翻译

- OCR 模式（默认）：使用本地 Tesseract.js（已内置 `lib/tesseract/`，含 eng + chi_sim 语言包，全程离线），识别文字行 → 翻译 → 按原位置覆盖。识别前统一把图片转为 Tesseract 可读的 PNG（WebP/AVIF 等格式也能识别），超大图自动等比缩到 2400px 内再识别（坐标按比例还原），并显式请求行级结构化输出，避免整图文字识别为空。
- 扩展页 CSP 仅允许本地脚本（MV3 限制），因此 Tesseract worker/core/语言包均使用内置本地文件；如需换语言，将 `.traineddata` 放入 `lib/tesseract/tessdata/` 并在设置中填写语言名即可。
- 多模态模式：把图片发给 AI 视觉模型，返回带位置信息的译文并覆盖。
- 若图片跨域导致页面内无法读取像素，后台会自动用扩展权限抓取图片字节再识别（WebP/AVIF 同样支持）。

## 目录结构

```
background/   service worker：引擎调度、缓存、队列、右键菜单、快捷键、OCR 调度
content/      内容脚本：遍历分组、渲染（双语/替换+样式继承）、图片翻译、状态栏
shared/       常量与配置存储（默认值、合并、翻译缓存）
options/      设置页：AI Key、流式参数、译文样式、网站偏好、图片、数据导入导出
popup/        工具栏弹窗
offscreen/    Tesseract.js OCR 离屏文档（内置本地资源，MV3 CSP 限制远程脚本）
lib/tesseract/ 本地 Tesseract.js + eng/chi_sim 语言包
assets/icons/  扩展图标
tests/        语法检查与核心逻辑单元测试
```

## 开发与测试

需要 Node.js（≥18）。

```bash
npm test        # 语法检查 + 日期过滤 + 渲染逻辑 + 分组跳过 单元测试
```

- `tests/check-syntax.mjs`：对全部扩展 JS 执行 `node --check`。
- `tests/datetest.mjs`：日期/时间文本识别（不翻译）逻辑。
- `tests/render-test.mjs`：渲染器行为（小控件行内译文、段落整段、替换模式、恢复原文）。
- `tests/walker-test.mjs`：文本分组与站点跳过选择器行为。

在浏览器里调试时：`chrome://extensions` → 开发者模式 → 加载已解压的扩展程序 → 选择本仓库目录。改完代码后在扩展卡片点「重新加载」即可生效。

## 隐私说明

- 免费引擎（Google / Microsoft）会把页面文本发送给对应服务用于翻译；AI 平台会把文本发送给你配置的 API 服务商。
- API Key 只保存在浏览器本地（`chrome.storage.local`），不会上传到除对应 AI 服务商之外的任何服务器。
- 本扩展不收集任何使用统计、不注入广告、不读取剪贴板/浏览历史。
- 本地 OCR 完全离线，图片不会离开你的设备（多模态模式除外，会把图片发给所配置的 AI 服务商）。

## 许可与支持

- 本项目基于 MIT 协议开源，详见 [LICENSE](LICENSE)。
- 如果你觉得好用，欢迎到 [donate-support](https://github.com/VirgoLeo1/donate-support) 支持作者。
