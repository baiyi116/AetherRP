# 开发日志 016：第三阶段里程碑 3.3 —— 独立「脚本管理」模块与一键全局静音

**日期**：2026-12-14  
**阶段**：Phase 3 - Milestone 3.3（独立脚本中心、酒馆助手脚本兼容与写卡纯净模式）

---

## 一、本阶段目标

按照与用户确认的架构决策，将 **「脚本模块」** 独立于 **「正则模块」** 和后续的 **「扩展插件模块」**，专门承接 SillyTavern 社区角色卡、预设以及用户自定义的酒馆助手（TavernHelper）脚本：

1. **一键全局禁用（写卡纯净模式）**：参考酒馆助手的便捷设计，支持一键静音所有全局/角色卡/预设脚本（不破坏各自单独开关状态），方便在平台内编写或调试角色卡时屏蔽额外脚本干扰。
2. **多格式自动提取**：同时兼容酒馆助手在真实卡片/预设中的两种常见嵌套格式——元组数组格式 `extensions.tavern_helper = [["scripts", [...]]]` 与对象格式 `extensions.tavern_helper = { scripts: [...] }`，导入角色卡/预设时自动提取并按作用域绑定，同时提供「扫描已有角色卡/预设」一键补提按钮。
3. **非强制重复功能提示 + AI 兼容性诊断**：自动识别与平台原生能力（如原生 MVU 引擎、原生正则、原生记忆）重叠的脚本并给出温和提示（绝不强制关闭），并支持一键调用副手模型分析脚本作用与兼容性。
4. **独立沙箱运行时（ScriptHost）**：在对话界面中为当前对话生效的脚本提供隔离沙箱、本地 jQuery/Lodash、`TavernHelper`/`eventOn`/`triggerSlash`/`toastr` 兼容桥接、脚本快捷按钮栏与实时控制台日志查看器。

---

## 二、核心实现清单

### 后端新增与改动
- **数据模型与数据库**：
  - [models.ts](file:///d:/agy/character%20card/rp-platform/server/src/types/models.ts)：新增 `ScriptItem`、`ScriptScope`、`ScriptButtonItem`，并在 `Phase2Config` 中新增 `scripts: { globalDisabled, autoExtractOnImport, showActionBar }`。
  - [database.ts](file:///d:/agy/character%20card/rp-platform/server/src/db/database.ts)：新增 `scripts` 数据表与 `(scope, target_id)` 索引，新增全局脚本静音配置默认值。
- **脚本解析与提取引擎**：
  - [scriptEngine.ts](file:///d:/agy/character%20card/rp-platform/server/src/services/scriptEngine.ts)：实现 `extractTavernHelperScripts`（支持元组数组、对象、嵌套文件夹与单脚本 JSON）、`detectNativeOverlapHint`（非强制原生功能重叠检测）、`syncEmbeddedScriptsForCharacter`、`syncEmbeddedScriptsForPreset` 以及幂等的 `rescanAllEmbeddedScripts`。
- **脚本管理路由**：
  - [scripts.ts](file:///d:/agy/character%20card/rp-platform/server/src/routes/scripts.ts)：提供 `GET /api/scripts`、`GET /api/scripts/for-chat/:chatId`（自动响应全局静音）、`PUT /api/scripts/global-mute`、`POST /api/scripts`、`POST /api/scripts/import`、`POST /api/scripts/rescan`、`PUT /api/scripts/:id`、`GET /api/scripts/:id/export`、`POST /api/scripts/:id/diagnose`（副手 AI 诊断）与 `DELETE /api/scripts/:id`。
- **导入与删除联动**：
  - [index.ts](file:///d:/agy/character%20card/rp-platform/server/src/index.ts)、[characters.ts](file:///d:/agy/character%20card/rp-platform/server/src/routes/characters.ts)、[presets.ts](file:///d:/agy/character%20card/rp-platform/server/src/routes/presets.ts)：导入角色卡或预设时自动提取自带脚本，删除角色卡或预设时同步清理其专属脚本。

### 前端新增与改动
- **独立脚本管理界面**：
  - [ScriptsManager.tsx](file:///d:/agy/character%20card/rp-platform/client/src/components/ScriptsManager.tsx)：在左侧主导航新增独立「脚本管理」入口，顶部提供醒目的 **「一键全局禁用 / 恢复脚本运行」** 横幅，支持按全部/全局/角色卡/预设筛选、搜索、扫描已有卡片/预设、导入/导出 TavernHelper JSON、代码编辑、快捷按钮可见性配置与 **「AI 兼容性分析」**。
- **沙箱运行时与快捷按钮栏**：
  - [ScriptHost.tsx](file:///d:/agy/character%20card/rp-platform/client/src/components/ScriptHost.tsx)：挂载在 [ChatView.tsx](file:///d:/agy/character%20card/rp-platform/client/src/components/ChatView.tsx) 输入框上方，在未静音时按作用域隔离运行生效脚本，展示脚本快捷按钮与可展开控制台日志，并在对话栏内也提供快捷一键静音/恢复按钮。
- **主框架与 API 接入**：
  - [App.tsx](file:///d:/agy/character%20card/rp-platform/client/src/App.tsx)、[types.ts](file:///d:/agy/character%20card/rp-platform/client/src/types.ts)、[api.ts](file:///d:/agy/character%20card/rp-platform/client/src/api.ts)。

---

## 三、构建与实测验证

1. **全量构建**：`npm run build`（前端 `tsc && vite build` + 后端 `tsc`）零报错通过。
2. **自动化端到端冒烟测试**（端口 `3091` 实测）：
   - `POST /api/scripts/rescan` 成功从已有角色卡（`【Sgw】蓝色小章鱼`、`深渊协奏曲`）与预设（`狐神抚`）中一次性提取 **7 条真实酒馆助手脚本**，且二次扫描幂等无重复；
   - 自动识别出 `var_update` 等 MVU 脚本并附带非强制原生重叠提示；
   - 验证了脚本手动新建、TavernHelper JSON 导出与重新导入闭环；
   - 验证了 `PUT /api/scripts/global-mute` 一键全局禁用后 `GET /api/scripts/for-chat/:chatId` 立即返回 `globalDisabled: true` 且清空运行列表，恢复后正常加载；
   - 测试用临时脚本、角色卡与对话均已自动清理。

---

## 四、下一步计划

待用户实测确认里程碑 3.3 无误后，推进 **里程碑 3.4：独立「扩展插件」模块**（官方 `AetherSDK` 与沙箱化浮窗/侧边栏/工具栏插件槽位，与脚本模块清晰分离）。
