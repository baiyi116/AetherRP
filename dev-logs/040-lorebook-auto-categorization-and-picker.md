# 040 - 世界书三类自动归类、实时绑定溯源与选书器降噪优化

## 变更目标
解决百张以上角色卡场景下大量世界书混杂平铺、通用书被淹没以及选书下拉框刷屏的问题：
1. **三类自动动态归类（四 Tab 视图）**：
   - `通用/全局`（默认）：全局启用、绑定用户人设或按需挂载的通用世界书。
   - `角色绑定`：绑定到任意一张或多张角色卡的专属世界书。
   - `对话沉淀`：记忆沉淀或角色卡 `chatbook` 生成并绑定在具体对话上的世界书。
   - `全部`：全局检索与清理视图，对未挂载任何目标且未全局启用的书标出「未挂载」。
2. **绑定名称实时同步**：
   - 全部绑定徽标（角色卡名、用户人设名、对话标题）均通过 ID 从实时状态动态解析，角色卡更新/改名或对话重命名后，世界书列表与详情页上的绑定名称即时同步更新，不会出现陈旧快照。
   - 搜索框同时支持按绑定角色名、人设名与对话标题检索。
3. **统一轻量化管理体验**：
   - 接入 `收藏` 置顶标签、单行横向标签条 + 独立 `TagPickerModal`（支持搜索与包含/排除三态筛选）。
   - 左侧列表改用高密度紧凑卡片，并支持悬停/一键切换「收藏」与「全局启用」。
4. **选书器降噪优化**：
   - 对话顶栏「配置 → 挂载世界书」新增实时搜索，并优先展示通用/本卡/人设/当前对话世界书，将其余角色的专属世界书折叠进「展开其他角色专属世界书」。
   - 角色卡内的 `LorebookBinder` 新增「全部 / 通用 / 已选」快速筛选并将已选世界书置顶。

## 主要改动
- [lorebookClassifier.ts](file:///d:/agy/character%20card/rp-platform/client/src/utils/lorebookClassifier.ts)：基于实时 ID 构建世界书归类与动态绑定名称映射。
- [LorebookManager.tsx](file:///d:/agy/character%20card/rp-platform/client/src/components/LorebookManager.tsx) & [App.tsx](file:///d:/agy/character%20card/rp-platform/client/src/App.tsx)：集成四 Tab 自动分类、实时绑定徽标、快捷全局/收藏开关与独立标签弹窗。
- [LorebookBinder.tsx](file:///d:/agy/character%20card/rp-platform/client/src/components/LorebookBinder.tsx) & [ChatView.tsx](file:///d:/agy/character%20card/rp-platform/client/src/components/ChatView.tsx)：优化选书器的搜索、分类筛选与其他角色专属书折叠。

## 验证
- `npm run build`（前端 `tsc && vite build` + 后端 `tsc`）零报错通过。
