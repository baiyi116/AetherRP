# 032 - 运行日志与诊断中心 & `start.bat` 丝滑启动/无痛退出优化

## 改动清单

1. **后端运行日志环形缓冲区与脱敏诊断 API**
   - 新增 `rp-platform/server/src/services/runtimeLogger.ts`：保留最近 300 条结构化运行日志，支持 `llm / mvu / status / memory / director / lorebook / system` 分类与 `info / warn / error` 级别；自动脱敏 `Bearer` / `sk-...` / `AIza...` / `?key=`；并在终端同步打印简洁彩色单行摘要。
   - 新增 `rp-platform/server/src/routes/logs.ts`：`GET /api/logs`（支持分类/级别筛选）、`GET /api/logs/report`（生成含接口路由摘要与最近 40 条日志的一键脱敏诊断报告）、`DELETE /api/logs`。
   - 在 `rp-platform/server/src/services/llmClient.ts` 与 `mvuEngine.ts` 埋点：完整记录每次模型调用（端点、模型名、发包通道、输入/输出预览、耗时、报错原文与重试）以及 MVU `<json_patch>` 解析结果。
2. **网页端「运行日志 & 诊断中心」**
   - 新增 `rp-platform/client/src/components/LogsPanel.tsx` 并挂载到左侧主导航（「运行日志 & 诊断」）。
   - 支持每 3 秒自动刷新、分类/级别筛选、点击展开查看输入上下文摘要/模型输出/报错原文、一键「复制脱敏诊断报告」、一键清空。
3. **丝滑启动与无痛退出（修复 `start.bat` 先开空白页 & `Ctrl+C` 问 Y/N 刷屏报错）**
   - 新增 `rp-platform/scripts/launcher.mjs`：直接启动单进程 `server/dist/index.js`（若产物不存在自动编译），带终端加载动画轮询 `http://localhost:3001/api/health`，**确认服务 100% 就绪后才自动打开浏览器**；捕获 `SIGINT / SIGTERM` 优雅退出。
   - 重写 `rp-platform/start.bat`：通过 `start "AetherRP" node scripts\launcher.mjs` 拉起独立 Node 窗口（脱离 `cmd.exe` 批处理进程树与 `concurrently`），彻底消除 `终止批处理操作吗(Y/N)?` 询问及 `npm error` 退出刷屏。
   - 在 `rp-platform/server/src/index.ts` 增加 `SIGINT / SIGTERM` 优雅关闭逻辑。

## 验证

- `npm run build`（client + server）零报错通过。
- 实测启动 `server/dist/index.js`：`/api/health`、`/api/logs`、`/api/logs/report` 均正常返回，且发送退出信号后干净退出（exit code 0，无报错刷屏）。
