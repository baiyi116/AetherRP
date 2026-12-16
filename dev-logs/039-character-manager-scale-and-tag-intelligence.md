# 039 - 大规模角色卡库管理、特殊收藏标签与本地/AI 双轨标签智能

## 变更目标
面向百张以上角色卡的长期使用场景，在不破坏现有清爽布局的前提下全面升级角色卡管理体验：
1. **续聊优先 + 单卡历史对话列表**：点击角色卡快捷对话按钮默认进入该角色最近活跃对话，无历史时才新建；详情页同时保留「继续对话」「新建对话」及可折叠「历史对话/分支」列表。
2. **「收藏」特殊置顶标签**：打上 `收藏` 标签的角色卡在卡库中始终排在最前面；在标签筛选栏、标签选择弹窗、快捷点选条以及每张角色卡自身的标签展示中，`收藏` 均固定排在第一位，并提供一键标星切换。
3. **双视图切换（详尽横条 vs 精简卡面网格）**：支持在详细列表（去除了冗余的 `V3 · 1 开场白` 文本，改为显示对话数）与 3 列精简卡面墙（仅显示封面与名称，悬停浮现快捷进聊）之间切换并持久化偏好；排序新增「最近玩过」。
4. **独立标签选择弹窗（含搜索与包含/排除筛选）**：主界面标签栏压缩为紧凑单行横向滚动，点「全部」或「从标签库选取」弹出独立弹窗，支持搜索、按频次/名称排序，筛选模式支持「包含（蓝）/ 排除（红 -）」三态切换。
5. **近似 / 跨语言标签冲突提示（零 Token）**：添加标签时本地即时检测大小写/标点差异、编辑距离及 40+ 组中英 RP 同义词，发现近似已有标签时弹窗询问「直接使用已有标签」或「仍新建」。
6. **本地零 Token 冗余标签整理 + 按需 AI 自动分析标签**：
   - 本地启发式扫描器可对单卡或全库一键识别 Chub.ai 等平台导入的水词、跨语言同义重复合并项、单卡超量（>6）中的孤立细碎词与异常长标签，勾选确认后批量清理/合并。
   - 详情页提供用户手动触发的「AI 自动分析」按钮，调用副手模型结合已有标签库推荐 3~6 个高辨识度标签并附理由，勾选后应用。
7. **「角色卡信息 & 自定义备注」资料栏**：支持记录来源网址（可一键外链打开）、作者/汉化、个人备注及自由增删自定义栏目（Key-Value），持久化至 SQLite `card_meta`，且原地更新角色卡时自动保留不被覆盖。

## 主要改动
- [database.ts](file:///d:/agy/character%20card/rp-platform/server/src/db/database.ts)：`characters` 表增量新增 `card_meta` 列。
- [models.ts](file:///d:/agy/character%20card/rp-platform/server/src/types/models.ts) & [types.ts](file:///d:/agy/character%20card/rp-platform/client/src/types.ts)：新增 `CharacterCardMeta` 类型与 `cardMeta` 字段。
- [characters.ts](file:///d:/agy/character%20card/rp-platform/server/src/routes/characters.ts)：读写 `card_meta`，新增 `POST /:id/suggest-tags` 按需 AI 标签推荐接口。
- [tagIntelligence.ts](file:///d:/agy/character%20card/rp-platform/client/src/utils/tagIntelligence.ts)：`FAVORITE_TAG` 置顶排序工具、中英同义词与 Levenshtein 近似匹配器、零 Token 冗余标签分析器。
- [TagPickerModal.tsx](file:///d:/agy/character%20card/rp-platform/client/src/components/TagPickerModal.tsx)：独立标签筛选 / 选取弹窗（搜索、排序、`收藏` 置顶、包含/排除三态）。
- [TagCleanupModal.tsx](file:///d:/agy/character%20card/rp-platform/client/src/components/TagCleanupModal.tsx)：零 Token 冗余标签整理弹窗（单卡/全库扫描、分类勾选、批量移除与合并）。
- [CharacterManager.tsx](file:///d:/agy/character%20card/rp-platform/client/src/components/CharacterManager.tsx) & [App.tsx](file:///d:/agy/character%20card/rp-platform/client/src/App.tsx)：集成全部双视图、续聊优先、收藏置顶、标签弹窗、冲突提示、AI 推荐、冗余整理与自定义资料栏。

## 验证
- `npm run build`（前端 `tsc && vite build` + 后端 `tsc`）零报错通过。
