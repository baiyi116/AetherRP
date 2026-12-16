# 041 - 全量数据备份压缩包（.zip）一键导入恢复

## 变更目标
在「模型路由 & 设置」页面原有的「导出全套数据 (.zip)」按钮旁新增 **「导入备份数据 (.zip)」**，支持直接上传 AetherRP 导出的 `.zip` 压缩包热恢复完整用户数据（SQLite 数据库与全部角色头像），无需手动停服覆盖文件夹。

## 主要改动
- [zipBackup.ts](file:///d:/agy/character%20card/rp-platform/server/src/services/zipBackup.ts)：新增零外部依赖的纯 Node.js `parseZipBuffer`（解析中央目录，兼容 STORED / DEFLATE 压缩），跨 Windows / Linux / Termux 一致运行。
- [database.ts](file:///d:/agy/character%20card/rp-platform/server/src/db/database.ts)：将 `db` 改为 ESM live-binding（`export let db`），抽离 `runDatabaseMigrations()` 并新增 `replaceDatabaseFileAndReopen()`：
  1. 校验 SQLite 文件头（`SQLite format 3\0`）；
  2. 替换前自动将当前库刷盘并另存为 `data/rp.sqlite.pre-restore.bak` 防误操作；
  3. 安全关闭旧句柄、清除陈旧 `-wal`/`-shm`、写入新库、重新打开并自动执行增量列迁移（兼容旧版备份）；
  4. 若打开或迁移失败则自动回滚原库。
- [config.ts](file:///d:/agy/character%20card/rp-platform/server/src/routes/config.ts)：新增 `POST /api/config/restore-zip`（上限 200MB），热恢复 `rp.sqlite` 并安全还原 `avatars/` 目录头像文件（防路径穿越）。
- [api.ts](file:///d:/agy/character%20card/rp-platform/client/src/api.ts) & [SettingsModal.tsx](file:///d:/agy/character%20card/rp-platform/client/src/components/SettingsModal.tsx)：在导出按钮旁新增「导入备份数据 (.zip)」按钮，带二次确认提示、恢复中状态与恢复完成后自动刷新页面。

## 验证
- `npm run build`（前端 `tsc && vite build` + 后端 `tsc`）零报错通过。
