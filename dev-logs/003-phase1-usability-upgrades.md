# 开发日志 003：Phase 1.1 体验增强（API 快捷工具 + 角色/人设多世界书绑定）

- **日期**：2026-12-11
- **阶段**：Phase 1.1（易用性补齐）
- **状态**：已完成构建与验证

---

## 一、新增功能清单

### 1. API 连接与模型管理升级（对标 SillyTavern 顺手体验）
- **接口地址一键自动填充**：在每个 API 接口卡片中提供「Gemini 官方直连 / OpenAI 官方 / DeepSeek 官方 / OpenRouter / 本地 Ollama」快捷填充按钮；切换协议类型时也会自动智能填充对应的默认 Base URL。
- **获取可用模型列表（`POST /api/config/fetch-models`）**：支持 Gemini 官方 `/v1beta/models` 与 OpenAI 兼容 `/v1/models` 协议，一键拉取后可在下拉框直接选择模型，也保留手动输入。
- **连通性测试（`POST /api/config/test-endpoint`）**：一键发送轻量测试请求，实时返回连通状态、响应耗时（ms）和模型实际回复或报错信息。
- **完整附加参数（Extra Parameters）**：每个接口可展开配置 `Temperature`、`Top-P`、`Top-K`、`Frequency Penalty`、`Presence Penalty`、`Max Tokens`、`上下文上限`，以及自定义 `Extra Headers (JSON)` 与 `Extra Body (JSON)`（可透传 Gemini `thinkingConfig` / `safetySettings` 或 OpenAI 兼容的 `reasoning_effort` 等参数）。

### 2. 角色卡 & 用户人设自定义多世界书绑定
- **数据库平滑迁移**：在 `server/src/db/database.ts` 增加 `ensureColumn` 自动迁移，为 `characters` 和 `personas` 表新增 `linked_lorebook_ids` 字段（向下兼容旧数据）。
- **角色卡多选绑定**：在「角色卡」编辑页新增世界书多选标签，支持自由绑定/解绑任意数量的世界书。
- **用户人设（Persona）多选绑定**：在「模型路由 & 设置 → 用户人设」页，为每个人设新增世界书多选标签，切换人设时自动生效。
- **对话级合并与来源可视化**：对话总装提示词时自动合并 **全局世界书 + 角色卡绑定世界书 + 当前人设绑定世界书 + 本对话手动勾选世界书**；聊天顶栏的「世界书」菜单会用彩色徽章清晰标出每本世界书的来源（`全局` / `角色` / `人设`）。

---

## 二、验证结果
- `npm run build`（前端 + 后端 TypeScript 编译与打包）零报错通过。
- 端到端验证通过：确认 `fetch-models` 参数校验正常，且分别绑定在角色卡与用户人设上的两本世界书在 `Prompt Inspector` 中均自动合并触发。
