# 030 - 预设适配（Tier 4）：`🦊玄狐・狐神撫` 桌宠面板、跨版本配置持久化与预设条目双向同步

## 根因分析

分析 `[主预设] V19.9.1 狐神抚` 内置的 5.17MB TavernHelper 脚本 `🦊玄狐・狐神撫`：

1. **桌宠与管理面板挂载方式**：脚本在 `ScriptHost` 同源沙盒 iframe 中运行，通过 `window.parent.document` 将悬浮桌宠（`#ss-float-bubble`）、控制面板（`#ss-control-panel`）以及绑定在 `#send_textarea` 上方的统一底栏（`#xh-dock`）直接挂载到主页面 DOM。
2. **跨版本缓存与 API 持久化**：所有开关配置、独立 API 配置与分角色记忆均通过同源 `localStorage`（`SPreset_*` 键族）与 `indexedDB` 存储。只要脚本运行在同一平台源（`localhost:3001`）下，导入新版狐神抚预设时即可自动继承所有已保存数据。
3. **此前不生效的 3 个障碍**：
   - `tavernBridge.ts` 的 `getPreset("in_use")` 仅返回了 `temperature/top_p/max_tokens`，缺少完整 `prompts[]` 数组，也没有实现 `updatePresetWith("in_use", updater)`、`replacePreset`、`setPreset`、`getPresetNames`、`getLoadedPresetName` 以及 `SillyTavern.getContext().chatCompletionSettings.prompts`；
   - `ScriptHost.tsx` 此前每次消息/变量更新都会在 render 中重新生成 `srcDoc`，导致 5MB 预设脚本反复销毁重载，且未向脚本传递当前预设与世界书元数据；
   - 当前数据库中 `🦊玄狐・狐神撫` 脚本处于关闭状态（`enabled = 0`）。

## 改动清单

- `rp-platform/client/src/utils/tavernBridge.ts`：
  - 新增 `formatPresetForTavernBridge(preset)`，将平台 `Preset.prompts` 完整映射为 TavernHelper `prompts[]`（含 `id / identifier / name / role / content / enabled / marker / injection_position / injection_depth`）。
  - 完整实现 `getPreset("in_use")`、`getLoadedPresetName()`、`getPresetNames()`、`replacePreset()`、`setPreset()`、`updatePresetWith()`，以及 `updateTavernRegexesWith` / `createChatMessages` 安全兼容桩。
  - 在 `SillyTavern.getContext()` 中同步暴露 `chatCompletionSettings.prompts`，并支持 `aether:th-sync` 实时同步最新预设数据。
- `rp-platform/client/src/components/ScriptHost.tsx`：
  - 接收 `activePreset`、`presetNames`、`worldbookMeta`；对每个脚本的 `srcDoc` 做严格 `useMemo`（仅在脚本列表/对话切换时构建，聊天与开关切换只通过 `postMessage` 增量同步，不再重载 5MB 脚本文档）。
  - 补齐 iframe `sandbox` 权限（`allow-forms allow-modals allow-popups allow-downloads`），并在脚本静音或卸载时自动清理挂载到主页面的 `#ss-float-bubble`、`#ss-control-panel`、`#xh-dock` 等浮层。
- `rp-platform/client/src/components/ChatView.tsx`：
  - 在 `aether:th-rpc` 中新增 `updatePreset` 处理器：将预设脚本通过 `updatePresetWith("in_use", ...)` 修改的条目开关、内容与采样参数持久化到当前预设并刷新全局状态。
  - 向 `<ScriptHost />` 传入当前 `activePreset`、`presetNames` 与 `worldbookMeta`。

## 验证

- `npm run build`（client + server）零报错通过。
