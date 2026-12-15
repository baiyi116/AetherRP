# 034 - 移动端自适应布局、布局模式自由切换与 Termux 启动兼容

## 改动清单

1. **「外观主题 & CSS」新增设备布局模式切换**（`ThemeStudio.tsx` + `config.ts` + `themeEngine.ts`）
   - 在 `UiThemeConfig` 新增 `deviceLayoutMode: 'auto' | 'desktop' | 'mobile'`（默认 `'auto'`，`<768px` 自动启用移动端布局），用户也可在「外观主题 & CSS」顶部一键手动切换并实时预览。
   - 新增响应式 Hook `useIsMobileLayout(mode)`。
2. **移动端导航侧滑抽屉与 `100dvh` 软键盘适配**（`App.tsx`）
   - 根容器升级为 `h-[100dvh]`，防止手机软键盘弹出时挤压顶部栏或输入框。
   - 移动端模式下左侧边栏改为全高覆盖式侧滑抽屉（带半透明遮罩），点击任意导航项或对话自动收起；非对话管理页面顶部自动显示带菜单键的移动端标题栏。
3. **对话页移动端全屏弹窗与触控优化**（`ChatView.tsx`）
   - 移动端下点击「状态中心 / 导演台 / 记忆库 / 扩展插件」不再侧边硬挤，而是弹出带「← 返回对话」顶栏的全屏面板（`fixed inset-0 z-50 h-[100dvh]`）。
   - 对话配置浮层适配窄屏宽度（`w-[min(86vw,320px)]`），消息区禁用横向溢出并收紧移动端留白。
4. **Termux 启动器兼容**（`scripts/launcher.mjs`）
   - 检测 Android / Termux 环境时改用 `termux-open-url` 并静默容错，支持在 Termux 中直接运行 `node scripts/launcher.mjs`。

## 验证

- `npm run build`（client + server）零报错通过，并已提交推送至 GitHub `main` 分支。
