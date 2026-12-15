# 开发日志 002：Phase 1 基础底座与 SillyTavern 兼容层落地完成

- **日期**：2026-12-11
- **阶段**：Phase 1（新架构底座 + ST 基础体验与资产兼容）
- **状态**：已完成构建与端到端冒烟验证

---

## 一、技术选型与架构亮点

1. **零 C++ 编译依赖的本地数据库**：利用当前环境 Node.js v22.20.0 原生内置的 `node:sqlite`（WAL 模式 + 外键约束），在 Windows 上无需折腾 `node-gyp` 即可稳定持久化存储角色卡、世界书、预设、正则、对话与楼层消息（数据库路径：`rp-platform/data/rp.sqlite`）。
2. **前后端彻底解耦**：
   - **后端（`server/`，Express + TypeScript，端口 `3001`）**：负责全部数据持久化、ST 格式解析、提示词总装、缓存分区计算、LLM 流式代理与模型路由。
   - **前端（`client/`，React 18 + Vite 6 + Tailwind CSS v4，端口 `5173`）**：轻量化暗色 RP 界面，负责流式展示、交互与管理面板。
3. **一键启动脚本**：在 `rp-platform/start.bat` 提供双击即可同时拉起前后端并打开浏览器的便捷入口。

---

## 二、已实现的核心模块清单

### 后端（`rp-platform/server/src/`）
- `db/database.ts`：SQLite Schema 初始化与默认种子数据（默认 Gemini Pro 主力槽位 + Gemini Flash 副手槽位、默认用户人设、默认缓存友好型轻量预设）。
- `services/pngCardParser.ts`：SillyTavern V2/V3 PNG `tEXt` 元数据块（`ccv3` / `chara`）解析、头像自动落地保存、内置 `character_book` 自动提取并建世界书绑定。
- `services/lorebookEngine.ts`：ST 世界书 JSON 导入器 + Phase 1 的 Layer 1（常驻）与 Layer 2（关键词/正则/排除/概率/一级递归）触发引擎（已为 Phase 2 预留 Layer 3 语义层与 Layer 4 AI 审校层扩展口）。
- `services/presetEngine.ts`：ST `OpenAI Settings` 预设导入器、基础宏替换（`{{char}}`/`{{user}}`/`{{setvar}}`/`{{getvar}}`/`{{//}}`）、**静态缓存区（Static Cache）与动态注入区（Dynamic Tail）分层总装器**、Token 估算与历史裁剪。
- `services/regexEngine.ts`：ST 正则 JSON 导入与显示/发送双模式过滤。
- `services/llmClient.ts`：统一流式调用器（支持 **Gemini 官方直连 SSE 协议** 与 **OpenAI 兼容反代协议**）及统一 Model Router 路由解析器。
- `routes/*.ts`：`config`、`characters`、`personas`、`lorebooks`、`presets`、`regex`、`chats` 全套 REST + SSE 接口（支持流式发送、Swipe 重生成、楼层编辑/删除、任意楼层开分支、Prompt Inspector 透视）。

### 前端（`rp-platform/client/src/`）
- `App.tsx`：主侧边栏（对话空间 / 角色卡 / 世界书 / 预设编排 / 模型路由与设置 + 最近对话与分支树列表）。
- `components/ChatView.tsx`：流式打字机聊天、单楼层 Swipe 左右切换与重生成、行内编辑/删除、从任意楼层开分支、单对话快捷切换预设/人设/世界书、显示正则一键开关。
- `components/PromptInspector.tsx`：上下文透视窗，直观展示静态缓存区 / 对话历史 / 动态注入区的 Token 分布、命中的世界书条目与完整发给模型的消息体。
- `components/CharacterManager.tsx`：支持拖入/批量导入 ST PNG/JSON 角色卡、新建与编辑角色设定。
- `components/LorebookManager.tsx`：批量导入 ST 世界书 JSON、全局开关、按条目搜索与编辑。
- `components/PresetManager.tsx`：批量导入 ST 预设 JSON、设为默认、采样参数编辑、可视化区分静态缓存区/动态区、支持开关/排序/`@D` 深度调整。
- `components/SettingsModal.tsx`：模型路由配置（主力模型 + 默认副手模型 + Phase 2 五大子功能独立覆写槽位）、用户人设管理、正则规则导入与开关。

---

## 三、验证结果

1. **全量构建验证（`npm run build`）**：
   - 前端 `tsc && vite build` 通过（0 报错，产物 214 kB）。
   - 后端 `tsc` 通过（0 报错）。
2. **端到端冒烟测试**：
   - `/api/health` 正常返回 `{ ok: true, name: 'AetherRP', phase: 1 }`；
   - 成功读取并导入真实 SillyTavern 预设 `Ny-Gemini-Sigon_1.3.json`（74 个提示词块）；
   - 成功创建角色（含多开场白自动转为 2 个初始 Swipe）、创建对话；
   - `Prompt Inspector` 准确输出 31 条组装消息与静态/历史/动态三区 Token 统计；
   - 成功从指定楼层创建剧情分支并完成测试数据清理。

---

## 四、使用方式
- 双击运行 `rp-platform/start.bat`（或在 `rp-platform` 目录执行 `npm run dev`），浏览器打开 `http://localhost:5173`。
- 首次使用建议顺序：① 在「模型路由 & 设置」填入 Gemini 或中转 API Key → ② 在「角色卡 / 世界书 / 预设」导入你现有的 SillyTavern 文件 → ③ 开始对话并随时用「透视上下文」检查效果。
