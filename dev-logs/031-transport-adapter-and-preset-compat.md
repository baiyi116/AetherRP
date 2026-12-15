# 031 - 服务端发包协议适配层（TransportAdapter）与现代社区预设全量兼容

## 背景与目标

针对社区最新一代“重加料”预设（以 `[主预设] V19.9.1 狐神抚` 与 `Kemini Aether-fr-3.72.json` 为代表），补齐服务端可插拔发包协议层与现代 ST 宏/预设正则导入能力，并在对话顶部提供按对话独立开关的通道选择器。

## 改动清单

1. **新增服务端发包协议适配服务**（`rp-platform/server/src/services/transportAdapter.ts`）
   - `standard`（标准直连，默认）：零额外开销，完整保留 Prompt Cache；并自动过滤误开启的 `[[FOX_4A_TOOL_CHANNEL]]` 哨兵消息，避免污染普通请求。
   - `squash`（压平重组）：兼容 `SPreset.ChatSquash`，清洗 `<regex order=N>` 与 `<|no-trans|>` 指令并合并相邻同角色消息，适配 `Kemini Aether-fr` 等预设与严格要求角色交替的接口。
   - `tool_buffer`（工具封装）：服务端原生 Tool-Call Buffer 通道，每轮生成随机工具名 `write_buffer_<hex>`、将上下文打包至 `tools` 定义、支持 `tool_choice` 4xx 自动降级为 `'auto'`，并内置增量状态机 `StreamingToolArgDecoder` 实时流式解码 `delta.tool_calls[].function.arguments` 中的 `buffer_content` 字段（同时支持非流式与普通 `content` 兜底回退）。
2. **扩展现代预设宏与内置正则自动导入**
   - `rp-platform/server/src/services/presetEngine.ts`：新增 `{{random::a,b,c}}`、`{{roll XdY}}`、`{{setglobalvar}}`、`{{getglobalvar}}`、`{{addvar}}`、`{{newline}}`、`{{space}}`。
   - `rp-platform/server/src/routes/presets.ts`：导入预设 JSON 时自动提取 `extensions.regex_scripts` 与 `extensions.SPreset.RegexBinding.regexes` 到 `regex_rules`（作用域 `preset`，删除预设时自动级联清理）。
3. **持久化与对话界面一键开关**
   - `rp-platform/server/src/db/database.ts`：`chats` 表安全新增 `transport_mode` 列（默认 `'standard'`）。
   - `rp-platform/server/src/routes/chats.ts` & `rp-platform/server/src/services/llmClient.ts`：在 `/send`、`/regenerate`、`/continue` 三条生成路径中全量接入 `transportMode`。
   - `rp-platform/client/src/components/ChatView.tsx`：在对话顶部工具栏新增「通道: 标准直连 / 压平重组 / 工具封装」按对话独立切换控件。

## 验证

- `npm run build`（client + server）零报错通过。
- 对 `StreamingToolArgDecoder`（含跨分片 `\n`、`\u4e2d` 转义与引号闭合）、`applySquashTransform`、`buildToolBufferPayload` 及 `{{random}}` / `{{roll}}` 宏进行脚本单测，全部通过。
