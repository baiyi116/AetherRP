# 开发日志 025：SillyTavern 角色卡库全量结构分类与酒馆助手兼容层分析

**日期**：2026-12-15  
**范围**：扫描 `D:\1-SillyTavern\SillyTavern\data\default-user\characters` 共 **391 张**角色卡，排除纯文字卡后，对 **106 张**富交互/美化/变量卡进行结构分类，并向 AetherRP 补导入了 5 类缺失的典型代表卡（目前平台内共 12 张代表卡，完整覆盖全库 7 种结构）。

---

## 一、全库 7 大角色卡结构类型与典型代表

| 类型 | 特征结构 | 原库数量 | 平台内已有/新导入代表卡 |
| :--- | :--- | :---: | :--- |
| **A 类** | **全栈 MVU + EJS 提示词模板 + 正则 HTML 状态栏** | 42 张 | `深渊协奏曲`、`Cos网吧`、`身为最终BOSS`、`蓝色小章鱼`（已有） |
| **B 类** | **MVU + 正则 HTML 状态栏（无 EJS）** | 22 张 | `主播模拟器`、`漫展女友`（已有） |
| **C 类** | **纯 MVU 变量驱动（无 HTML 状态栏）** | 4 张 | **`凌清月`**（本次新导入） |
| **D 类** | **非 MVU，但重度依赖酒馆助手 API + 多正则 HTML 互动应用** | 19 张 | **`-群聊模拟器2.0`**（本次新导入，15 条正则） |
| **E 类** | **开场白 `first_mes` 直接内嵌代码块 HTML 互动页（0 正则）** | 4 张 | **`破产大小姐`**（本次新导入，0 条正则） |
| **F 类** | **纯正则 CSS/HTML 美化（无 JS API、无 MVU）** | 14 张 | **`县城`**（本次新导入，5 条正则） |
| **G 类** | **纯酒馆助手后台脚本（无正则 HTML、无 MVU）** | 1 张 | **`迷失东京v3.0.1`**（本次新导入，0 条正则） |

---

## 二、《主播模拟器》提示「未连接酒馆助手」的精准根因

经直接反查《主播模拟器》源码，其创角提交函数 `submitCreation()` 里有如下前置校验：

```js
const TH = window.TavernHelper || window.parent?.TavernHelper;
if (!TH?.getVariables || !TH?.updateVariablesWith || !TH?.getLastMessageId) {
  alert('未连接酒馆助手，签约未保存。请确认在酒馆消息界面中打开此页。');
  return;
}
```

- 触发报错的直接原因：当前 `SandboxedHtmlFrame` 的轻量兼容层缺少 `updateVariablesWith`（以及将变量修改持久化回写到 AetherRP `chat_variables` 表的双向桥接）。
- 同理，新导入的 E 类代表卡 **`破产大小姐`** 在 `first_mes` 里使用了 ` ```text <body>...</body> ``` ` 代码块（酒馆助手会自动识别含 `<body>` 的代码块并渲染为 iframe），目前我们的正文渲染器只识别 ` ```html ` 和正则替换后的 HTML，因此会直接显示源码提示“你装酒馆助手了吗？”。

---

## 三、全库 12 张代表卡的酒馆助手 / ST 接口依赖统计（二八定律）

按调用频次统计，社区富交互卡真正高频依赖的并非 SillyTavern 庞杂的底层内部对象，而是集中在 **4 个清晰的轻量接口簇**：

1. **Tier 1 · 变量与 MVU 读写闭环（覆盖 A/B/C 类共 68 张卡，占比 64%）**
   - `getVariables` / `replaceVariables` / `insertOrAssignVariables` / **`updateVariablesWith`**（需真正通过 `postMessage` 持久化写回 AetherRP SQLite `chat_variables`）
   - `Mvu.events` / `Mvu.setMvuData`（向前端状态栏广播变量更新）
2. **Tier 2 · 聊天消息与事件总线闭环（覆盖 7/12 代表卡）**
   - `getChatMessages` / `getLastMessageId` / `setChatMessages`（供 `迷失东京` 等脚本自动修改消息排版）
   - `triggerSlash` / `eventOn` / `eventEmit` / `SillyTavern.getContext()`
3. **Tier 3 · 世界书与预设只读/更新桥接（覆盖 `主播模拟器`、`漫展女友`、`-群聊模拟器2.0`）**
   - `getCharWorldbookNames` / `getWorldbook` / `updateWorldbookWith` / `getPreset`
4. **Tier 4 · 渲染器、前端依赖与模板补齐**
   - **渲染器**：自动识别 ` ```text ` / ` ```html ` 中包含 `<body>`/`<html>`/`<script>` 的代码块并用 `SandboxedHtmlFrame` 渲染（直接解锁 E 类卡 `破产大小姐`）；
   - **沙箱前端库**：本地补齐 `vue.global.prod.js`（消除 `Vue is not defined`）与轻量 `zod`（消除 `z is not defined`）；
   - **局部生成桥接**：`generate` / `generateRaw` 桥接到 AetherRP 副手模型（解锁 `主播模拟器` 创角文案生成、`身为最终BOSS` 等）；
   - **EJS 提示词模板引擎（`<% ... %>`）**：A 类 42 张卡普遍在世界书/预设中使用了 `ST-Prompt-Template`（EJS）根据 MVU 变量动态拼接提示词，可在 `presetEngine` 装配阶段原生求值。

---

## 四、建议的分步适配实施路线（待用户确认后动工）

- **适配第 1 步（最高性价比，直接打通《主播模拟器》《破产大小姐》《县城》《迷失东京》等大多数卡）**：
  - 统一升级 `SandboxedHtmlFrame` 与 `ScriptHost` 共用的 **TavernHelper 协议桥接层**（补齐 Tier 1 变量双向持久化 + `updateVariablesWith` + `Mvu` 兼容对象 + Tier 2 消息读写 + ` ```text <body>` 代码块渲染）。
- **适配第 2 步（打通《漫展女友》《-群聊模拟器2.0》等世界书联动与局部生成卡）**：
  - 补齐 Tier 3 世界书读写桥接（`getCharWorldbookNames` / `getWorldbook` / `updateWorldbookWith`）+ `generate` / `generateRaw` 桥接至副手模型。
- **适配第 3 步（打通 42 张 A 类 EJS+Vue/Zod 重型卡，含《深渊协奏曲》）**：
  - 后端接入轻量 EJS 模板求值（在装配提示词前结合 `statData` 渲染 `<% ... %>`），前端沙箱按需提供本地 Vue/Zod 与图片上传转 Base64 写回变量支持。
