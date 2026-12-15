# 开发日志 020：第三阶段收官里程碑 3.6 —— 内置 AI 提示词工坊、细粒度任务模型分流、后台状态提示与全量 ZIP 备份

**日期**：2026-12-15  
**阶段**：Phase 3 - Milestone 3.6（第三阶段收官：高自由度定制与数据安全闭环）

---

## 一、本阶段目标

作为第三阶段的收官补强，本里程碑将平台所有内置 AI 的自由度、可观测性与数据安全推向完整形态：

1. **全平台「AI 提示词工坊」（11 处内置系统提示词统一自定义）**：
   - 将导演大纲生成、狐构六维滚动、短期导向建议、AI 帮答、狐裁前置裁判、世界时钟校验、双轨记忆提炼、独立状态推演、世界书目录简介、世界书 Layer 4 AI 策展、实时狐搜自动判断共 **11 处内置系统提示词** 统一收拢到注册表；
   - 支持自由编辑、标记「已自定义」、单条/全部一键恢复默认，以及整套自定义提示词包（`.json`）导入导出。
2. **细粒度任务模型分流补齐（8 项独立模型覆写）**：
   - 在模型路由设置页中，补全「双层活体大纲 / 狐构滚动」「狐裁前置导演裁判」「AI 帮答」「世界时钟校验」的独立模型指派，全部默认继承副手模型，可按需指派给更强或更便宜的专用模型。
3. **对话后台引擎状态微提示**：
   - 每轮回复结束后，对话页顶部展示轻量的后台同步状态胶囊（`记忆 / 时钟 / 大纲 / 状态` 的 `⟳ / ✓ / ✗` 状态，出错时悬停可查看原因），让后台异步任务透明可控。
4. **SillyTavern 同款全量用户数据打包备份（`.zip`）**：
   - 导出前自动执行 `PRAGMA wal_checkpoint(TRUNCATE)` 将 WAL 日志安全落盘至 `rp.sqlite`，随后用纯 Node 标准 DEFLATE ZIP 打包器将整个 `data/` 目录（`rp.sqlite` + `avatars/` 全部角色头像，自动剔除临时 `-wal/-shm` 锁文件）打包下载；
   - 恢复或换机迁移时，只需将压缩包解压覆盖 `rp-platform/data` 文件夹即可完整还原所有数据。

---

## 二、核心实现清单

### 后端新增与改动
- [promptRegistry.ts](file:///d:/agy/character%20card/rp-platform/server/src/services/promptRegistry.ts)：统一注册 11 项内置 AI 系统提示词元数据与默认值，持久化自定义覆写至 `app_config` 并提供 `getEffectivePrompt(key, vars)`。
- [zipBackup.ts](file:///d:/agy/character%20card/rp-platform/server/src/services/zipBackup.ts)：零外部依赖的纯 Node ZIP 打包引擎（CRC32 + DEFLATE + UTF-8 文件名标记）。
- [bgTaskTracker.ts](file:///d:/agy/character%20card/rp-platform/server/src/services/bgTaskTracker.ts)：每对话后台异步任务状态追踪器。
- **全引擎接入**：[directorEngine.ts](file:///d:/agy/character%20card/rp-platform/server/src/services/directorEngine.ts)、[memoryEngine.ts](file:///d:/agy/character%20card/rp-platform/server/src/services/memoryEngine.ts)、[statusEngine.ts](file:///d:/agy/character%20card/rp-platform/server/src/services/statusEngine.ts)、[lorebookEngine.ts](file:///d:/agy/character%20card/rp-platform/server/src/services/lorebookEngine.ts)、[webSearchEngine.ts](file:///d:/agy/character%20card/rp-platform/server/src/services/webSearchEngine.ts)。
- **路由新增**：[config.ts](file:///d:/agy/character%20card/rp-platform/server/src/routes/config.ts)（`/prompts` CRUD/reset/export/import + `/backup-zip`）、[chats.ts](file:///d:/agy/character%20card/rp-platform/server/src/routes/chats.ts)（后台任务状态记录 + `GET /:id/bg-status`）。

### 前端新增与改动
- [PromptStudioTab.tsx](file:///d:/agy/character%20card/rp-platform/client/src/components/PromptStudioTab.tsx)：独立的「AI 提示词工坊」编辑界面。
- [SettingsModal.tsx](file:///d:/agy/character%20card/rp-platform/client/src/components/SettingsModal.tsx)：新增「AI 提示词工坊」标签页、补齐 8 项任务独立模型分流、新增「一键导出全套数据 (.zip)」备份卡片。
- [ChatView.tsx](file:///d:/agy/character%20card/rp-platform/client/src/components/ChatView.tsx)：接入后台同步状态轮询与顶部轻提示胶囊。

---

## 三、构建与实测验证

1. **全量构建**：`npm run build`（前端 `tsc && vite build` + 后端 `tsc`）零报错通过。
2. **自动化端到端冒烟测试**（端口 `3096` 实测）：
   - 验证 11 项内置提示词列表、自定义保存、JSON 导出、单条恢复默认全部通过；
   - 验证 `GET /api/config/backup-zip` 生成标准 ZIP 压缩包，并经 Windows `System.IO.Compression.ZipFile` 真实解包校验内含 `data/rp.sqlite` 与 `data/avatars/*.png`；
   - 验证 `GET /api/chats/:id/bg-status` 返回规范的 4 项后台任务状态。

---

## 四、阶段里程碑总结

至此，**AetherRP 第一、二、三阶段规划已全部完成并落地验证**！
- **Phase 1**：SillyTavern 双向兼容底座（V2/V3 角色卡、世界书、预设、正则、`.jsonl`、前缀缓存与动态尾段装配、多模型路由）。
- **Phase 2**：4 层世界书引擎（常驻/关键词/语义/AI策展）、双轨记忆与防全知、开放状态中心与作者美化/原生 MVU、非强制冲突检测雷达。
- **Phase 3**：导演中枢（狐构六维活体大纲、世界时钟、短期导向与 AI 帮答、狐裁思维链）、动静结合杀八股与实时狐搜、独立脚本管理（含写卡一键静音）、独立扩展插件中心（`AetherSDK` 与桌面浮窗/侧边栏/顶栏三槽位）、Agent 管家 2.0（多会话 + 写卡器/世界书/工匠专精预设 + 角色/世界书/预设挂载与编辑）、内置 AI 提示词工坊与全量 ZIP 备份。
