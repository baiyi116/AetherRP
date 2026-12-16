# 042 - 竖版移动端 UI v2 重构：标准手机宽度外壳、单页列表/详情切换与极简单行对话栏

## 变更动机
此前移动端竖屏存在两大核心痛点：
1. 角色卡、世界书、预设、脚本、扩展插件沿用了桌面端上下分栏，导致手机屏幕上列表与详情互相挤压、角色卡库被详情区占领；
2. 对话顶栏按钮过多折成多行，叠加底部快捷动作栏严重压缩正文阅读区。

## 主要改动
1. **标准手机宽度自适应外壳**（[App.tsx](file:///d:/agy/character%20card/rp-platform/client/src/App.tsx)）
   - 竖版模式下外层采用 `w-full max-w-[440px] mx-auto h-[100dvh]` 居中容器（平板/宽屏/折叠屏展开时两侧自然留黑居中，普通手机铺满宽度，且高度随软键盘弹出动态自适应，避免等比缩放变形）。
   - 向五大资产/系统管理页统一透传 `isMobileLayout`。
2. **五大管理页全面改为手机原生「列表页 ⇄ 详情页」单页切换**
   - [CharacterManager.tsx](file:///d:/agy/character%20card/rp-platform/client/src/components/CharacterManager.tsx)、[LorebookManager.tsx](file:///d:/agy/character%20card/rp-platform/client/src/components/LorebookManager.tsx)、[PresetManager.tsx](file:///d:/agy/character%20card/rp-platform/client/src/components/PresetManager.tsx)、[ScriptsManager.tsx](file:///d:/agy/character%20card/rp-platform/client/src/components/ScriptsManager.tsx)、[PluginsManager.tsx](file:///d:/agy/character%20card/rp-platform/client/src/components/PluginsManager.tsx)：
   - 竖版模式下默认 100% 全屏显示列表页，点击条目后切入 100% 全屏详情编辑页（顶部固定 `← 返回列表` 与快捷保存栏），彻底消除上下分栏互相遮挡与挤压。
3. **竖版对话中心极简单行重构**（[ChatView.tsx](file:///d:/agy/character%20card/rp-platform/client/src/components/ChatView.tsx)）
   - **顶栏严格单行**：仅保留 `[☰]` + 头像/角色名 + `[状态]` + `[工具]`，点击 `[工具]` 从顶栏下方展开九宫格功能抽屉（对话配置 / 导演台 / 状态中心 / 记忆库 / 提示词透视 / 沉浸模式 / 插件），彻底不换行。
   - **底栏默认单行**：`[+]`（按需展开 AI 帮答 / 继续 / AI 发言 / 快捷动作）+ 单行自适应输入框 + `[发送]`，把 85%+ 的屏幕高度真正还给对话正文。

## 验证
- `npm run build`（前端 `tsc && vite build` + 后端 `tsc`）零报错通过。
- 在 `390×844` 手机竖屏视口下实测验证角色卡库、角色详情页、世界书库与对话界面布局。
