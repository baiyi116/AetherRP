# AetherRP (v1.1 个人存档版)

面向现代 LLM 的本地 Web 端 Agentic RP 平台，向下兼容 SillyTavern 角色卡 / 世界书 / 预设 / 正则 / TavernHelper 生态。

## 目录结构
- `rp-platform/`：前后端主程序（React + Vite + Express + SQLite）
- `dev-logs/`：完整开发过程日志（001 ~ 033）

---

## 安装与启动

### 环境要求
- **Node.js 22+**（内置 `node:sqlite`，无需额外安装数据库或编译原生模块）

### 首次安装
```bash
git clone https://github.com/baiyi116/AetherRP.git
cd AetherRP/rp-platform
npm run install:all
npm run build
```

### 日常启动与关闭
- **Windows**：直接双击 `rp-platform/start.bat`（服务就绪后自动打开 `http://localhost:3001`，在终端按 `Ctrl+C` 即可干净退出）。
- **命令行 / 其他系统**：
  ```bash
  cd rp-platform
  node scripts/launcher.mjs
  ```

---

## 简要使用说明

1. **配置模型接口**：进入左侧「模型路由 & 设置」，添加主模型与副手模型（支持 OpenAI 兼容中转与 Gemini 官方接口，点击「获取可用模型」与「测试连接」验证）。
2. **导入资产**：可在「角色卡 / 世界书 / 预设编排」直接导入 SillyTavern 的 PNG/JSON 角色卡、世界书与预设（会自动提取内置正则与脚本）。
3. **开始对话**：从角色卡发起对话，顶部「对话配置」可随时切换预设、人设、挂载世界书与发包通道（默认「标准直连」，按需切换「压平重组」或「工具封装」）。
4. **进阶工具**：对话右上角可随时展开「导演台（大纲/思维链/防八股/联网）」「状态中心（独立渲染与 MVU 变量编辑）」「记忆库（双轨摘要）」，左侧「外观主题 & CSS」可自定义排版、壁纸与样式，「运行日志 & 诊断」可查看实时调用与脱敏报错报告。

> **隐私提示**：`rp-platform/data/`（含本地 SQLite 数据库、API Key、聊天记录及导入的第三方资产）已通过 `.gitignore` 排除，不会随仓库同步。如需备份全部个人数据，可在「设置」中一键导出完整压缩包。
