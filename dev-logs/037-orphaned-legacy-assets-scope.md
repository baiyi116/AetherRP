# 037 - 第四作用域「遗留资源」（Orphaned）与来源溯源

## 变更动机
此前在删除角色卡 / 预设 / 世界书时，若用户取消勾选部分关联的脚本、正则、状态栏模板或扩展插件以选择保留，防孤儿保护会将它们转为 `scope = 'global'` 且保持原启用状态，可能导致原专属规则意外污染所有对话。

现改为新增第四种作用域 **`orphaned`（遗留资源）**：
- 自动停用（`enabled = 0`），运行时绝不执行；
- 写入 `legacy_info`（原来源类型、原源文件名称、删除时间），方便用户事后排查、清理或手动重新绑定到新的全局/角色卡/预设并启用。

## 主要改动

### 1. 数据模型与 SQLite 迁移
- [database.ts](file:///d:/agy/character%20card/rp-platform/server/src/db/database.ts)：为 `scripts`、`regex_rules`、`status_templates`、`plugins` 四张表通过 `ensureColumn` 增量补齐 `legacy_info TEXT` 列。
- [models.ts](file:///d:/agy/character%20card/rp-platform/server/src/types/models.ts) & [types.ts](file:///d:/agy/character%20card/rp-platform/client/src/types.ts)：新增 `LegacyAssetInfo` 类型（`{ sourceType, sourceName, deletedAt }`），在四类资源的作用域联合类型中加入 `'orphaned'`。

### 2. 删除逻辑与运行时严格隔离
- [characters.ts](file:///d:/agy/character%20card/rp-platform/server/src/routes/characters.ts)、[presets.ts](file:///d:/agy/character%20card/rp-platform/server/src/routes/presets.ts)、[lorebooks.ts](file:///d:/agy/character%20card/rp-platform/server/src/routes/lorebooks.ts)：删除源文件时，未勾选删除的关联资源统一更新为 `scope = 'orphaned', target_id = NULL, enabled = 0, legacy_info = JSON.stringify({ sourceType, sourceName, deletedAt })`。
- [scripts.ts](file:///d:/agy/character%20card/rp-platform/server/src/routes/scripts.ts)、[plugins.ts](file:///d:/agy/character%20card/rp-platform/server/src/routes/plugins.ts)、[regex.ts](file:///d:/agy/character%20card/rp-platform/server/src/routes/regex.ts)、[status.ts](file:///d:/agy/character%20card/rp-platform/server/src/routes/status.ts)：
  - `PUT` 接口支持保存 `scope = 'orphaned'`，且处于 `'orphaned'` 时强制 `enabled = 0`、`target_id = NULL`；
  - 当用户手动将作用域重新切换为 `global` / `character` / `preset` 时，自动清除 `legacy_info`，允许用户重新启用。
- [statusEngine.ts](file:///d:/agy/character%20card/rp-platform/server/src/services/statusEngine.ts) & [ChatView.tsx](file:///d:/agy/character%20card/rp-platform/client/src/components/ChatView.tsx)：运行时显式过滤掉 `scope === 'orphaned'` 的状态栏模板、插件、脚本与正则，确保绝不误触发。

### 3. 前端管理界面展示
- [DeleteWithAssetsModal.tsx](file:///d:/agy/character%20card/rp-platform/client/src/components/DeleteWithAssetsModal.tsx)：提示文案更新为「未勾选保留的关联项将转为「遗留资源」并自动停用，同时记录原来源与删除时间」。
- [ScriptsManager.tsx](file:///d:/agy/character%20card/rp-platform/client/src/components/ScriptsManager.tsx)：新增「遗留」筛选标签、作用域下拉项、列表来源摘要、编辑器溯源提示栏，遗留状态下禁用启用复选框。
- [PluginsManager.tsx](file:///d:/agy/character%20card/rp-platform/client/src/components/PluginsManager.tsx)：列表显示「遗留」徽标与原来源名称，编辑区展示遗留提示栏与作用域选项。
- [StatusPanel.tsx](file:///d:/agy/character%20card/rp-platform/client/src/components/StatusPanel.tsx)：模板列表显示「遗留资源」徽标与来源/删除时间提示，支持编辑切换作用域后重新启用。
- [SettingsModal.tsx](file:///d:/agy/character%20card/rp-platform/client/src/components/SettingsModal.tsx)：正则列表显示「遗留资源」徽标与来源/删除时间提示，支持直接更改生效范围后重新启用。

## 验证
- `npm run build`（前端 `tsc && vite build` + 后端 `tsc`）零报错通过。
