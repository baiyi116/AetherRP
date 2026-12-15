# 开发日志 017：第三阶段里程碑 3.4 —— 独立「扩展插件」中心与 AetherSDK 沙箱体系

**日期**：2026-12-14  
**阶段**：Phase 3 - Milestone 3.4（官方插件协议、三槽位挂载与桌面浮窗体验）

---

## 一、本阶段目标

将 **「扩展插件」** 与前一步的 **「脚本管理」** 彻底解耦，为社区与用户提供一套结构化、权限可控、沙箱隔离的现代插件体系：

1. **官方 `AetherSDK` v1.0 沙箱协议**：每个插件运行在独立的 `sandbox="allow-scripts"` iframe 中，通过 `postMessage` 桥接平台能力（读取当前对话上下文、写入输入框、发送消息、弹出轻提示、以及持久化到 SQLite 的专属键值存储），未声明勾选的权限会被 SDK 自动拦截。
2. **三大原生 UI 挂载槽位（Slot）**：
   - `floating_widget`：**桌面浮窗（桌面宠物风格）**——可自由拖动的悬浮胶囊，点击展开可缩放的悬浮工具窗；
   - `side_tab`：**对话右侧抽屉面板**——与「导演台 / 状态中心 / 记忆库」并列挂载，复用可拖拽调宽的右侧抽屉；
   - `toolbar_button`：**对话顶栏弹窗按钮**——点击后在对话上方弹出模态窗口。
3. **内置两款即装即用的官方示例插件**：
   - 🎲 **跑团骰子与检定器**（`floating_widget`）：支持 `1d20` / `1d100` / `2d6` / 自定义表达式掷骰，一键填入输入框或直接发送到对话；
   - 📝 **剧情灵感便签本**（`side_tab`）：挂载在对话右侧抽屉，按对话 ID 自动持久化保存灵感笔记，支持选中文字一键填入输入框。

---

## 二、核心实现清单

### 后端新增与改动
- **数据模型与数据库**：
  - [models.ts](file:///d:/agy/character%20card/rp-platform/server/src/types/models.ts)：新增 `PluginSlot`、`PluginPermission`、`PluginItem`。
  - [database.ts](file:///d:/agy/character%20card/rp-platform/server/src/db/database.ts)：新增 `plugins` 表（含 `manifest_id` 唯一键、`slot`、`permissions`、`html_content`、`storage_data`、`is_builtin`）。
- **内置示例插件与路由**：
  - [builtinPlugins.ts](file:///d:/agy/character%20card/rp-platform/server/src/services/builtinPlugins.ts)：启动时幂等初始化两款官方示例插件（保留用户后续的编辑与开关状态）。
  - [plugins.ts](file:///d:/agy/character%20card/rp-platform/server/src/routes/plugins.ts) & [index.ts](file:///d:/agy/character%20card/rp-platform/server/src/index.ts)：提供 `GET/POST/PUT/DELETE /api/plugins`、`POST /api/plugins/import`、`GET /api/plugins/:id/export`（标准 `aetherrp-plugin-v1` JSON 插件包）以及 `PUT /api/plugins/:id/storage`（插件键值持久化）。

### 前端新增与改动
- **沙箱运行器与浮窗容器**：
  - [PluginFrame.tsx](file:///d:/agy/character%20card/rp-platform/client/src/components/PluginFrame.tsx)：向插件 iframe 注入 `window.AetherSDK`，并通过 `postMessage` 实时同步对话切换与新消息事件而不重载插件状态。
  - [FloatingPluginDock.tsx](file:///d:/agy/character%20card/rp-platform/client/src/components/FloatingPluginDock.tsx)：实现可拖拽定位、可缩放窗口的桌面浮窗容器。
- **独立插件管理中心**：
  - [PluginsManager.tsx](file:///d:/agy/character%20card/rp-platform/client/src/components/PluginsManager.tsx)：在左侧主导航新增 **「扩展插件」** 入口，支持安装/导出 `.aether-plugin.json`、新建插件（自带可运行模板）、切换挂载槽位、细粒度勾选权限、源码编辑与折叠式 **「AetherSDK 速查手册」**。
- **主框架与对话页联动**：
  - [App.tsx](file:///d:/agy/character%20card/rp-platform/client/src/App.tsx)、[ChatView.tsx](file:///d:/agy/character%20card/rp-platform/client/src/components/ChatView.tsx)、[types.ts](file:///d:/agy/character%20card/rp-platform/client/src/types.ts)、[api.ts](file:///d:/agy/character%20card/rp-platform/client/src/api.ts)。

---

## 三、构建与实测验证

1. **全量构建**：`npm run build`（前端 `tsc && vite build` + 后端 `tsc`）零报错通过。
2. **自动化端到端冒烟测试**（端口 `3092` 实测）：
   - 验证两款内置示例插件（`🎲 跑团骰子与检定器`、`📝 剧情灵感便签本`）自动初始化就绪；
   - 验证自定义插件创建、SQLite 持久化存储读写（`PUT /api/plugins/:id/storage`）、标准 `aetherrp-plugin-v1` 插件包导出与按 `manifestId` 覆盖更新导入闭环；
   - 测试数据已自动清理。

---

## 四、下一步计划

待用户实测确认里程碑 3.4 无误后，推进 **里程碑 3.5：平台内置「Agent 管家模式」**（通过自然语言对话，以可控的 Tool Calling 自动帮你创建/修改角色卡、编写正则、维护世界书与调整平台设置，并支持执行前二次确认开关）。
