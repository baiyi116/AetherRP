# 开发日志 022：可迁移脚本自动检测、AI 预览确认迁移与作用域绑定继承

**日期**：2026-12-15  
**阶段**：Phase 3 收口增强（酒馆助手旧脚本智能迁移闭环）

---

## 一、本阶段目标

1. **零 Token 可迁移脚本自动检测**：静态识别酒馆助手脚本类型（自动跳过平台已原生内置的纯 MVU 引擎脚本），将状态追踪/小手机类脚本标记为 **「可迁移为原生状态模板」**，将依赖父页面 DOM 注入/桌面宠物/悬浮工具栏类脚本标记为 **「可迁移为 AetherSDK 扩展插件」**。
2. **AI 迁移预览与用户确认机制**：点击迁移后先由副手模型生成完整草稿并在弹窗中展示（支持手动微调名称、分析规则或插件 HTML），由用户选择 **「确认入库并禁用原脚本（推荐）」**、**「仅入库（保留原脚本）」** 或 **「取消」**。
3. **完整继承原「角色卡 / 预设 / 世界书」作用域绑定**：
   - 为 `status_templates` 与 `plugins` 新增 `scope`（`global` / `character` / `preset`）与 `target_id` 字段；
   - 迁移角色卡自带脚本时，自动继承绑定到该角色卡（若角色卡绑定了世界书，状态模板也会自动关联其 `linkedLorebookId`）；
   - 迁移预设自带脚本时，自动继承绑定到该预设，仅在使用该预设时生效（且可在「扩展插件」中随时手动切换为全局或其他绑定）。

---

## 二、核心改动清单

- **数据库与类型**：[database.ts](file:///d:/agy/character%20card/rp-platform/server/src/db/database.ts)、[models.ts](file:///d:/agy/character%20card/rp-platform/server/src/types/models.ts)、[types.ts](file:///d:/agy/character%20card/rp-platform/client/src/types.ts)
- **检测与迁移后端**：[scriptEngine.ts](file:///d:/agy/character%20card/rp-platform/server/src/services/scriptEngine.ts)（`detectMigrationCandidate`）、[scripts.ts](file:///d:/agy/character%20card/rp-platform/server/src/routes/scripts.ts)（`POST /:id/migrate-preview` & `POST /:id/migrate-apply`）
- **作用域严格隔离**：[statusEngine.ts](file:///d:/agy/character%20card/rp-platform/server/src/services/statusEngine.ts)、[plugins.ts](file:///d:/agy/character%20card/rp-platform/server/src/routes/plugins.ts)、[ChatView.tsx](file:///d:/agy/character%20card/rp-platform/client/src/components/ChatView.tsx)
- **前端界面**：[ScriptsManager.tsx](file:///d:/agy/character%20card/rp-platform/client/src/components/ScriptsManager.tsx)（可迁移标签、迁移横幅与预览确认弹窗）、[PluginsManager.tsx](file:///d:/agy/character%20card/rp-platform/client/src/components/PluginsManager.tsx)（插件作用域绑定选择器）、[App.tsx](file:///d:/agy/character%20card/rp-platform/client/src/App.tsx)、[api.ts](file:///d:/agy/character%20card/rp-platform/client/src/api.ts)

---

## 三、构建与实测验证

- `npm run build`（前端 + 后端）零报错通过；
- 自动化端到端实测验证：状态追踪器与桌面工具栏脚本的零 Token 自动分类、迁移入库后自动继承原角色卡 `scope` / `targetId` 以及自动禁用原脚本全部通过，测试数据已自动清理。
