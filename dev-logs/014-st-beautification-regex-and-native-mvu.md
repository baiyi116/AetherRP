# 开发日志 014：社区角色卡美化机制盘点与原生 MVU / 作者美化正则全链路打通

- **日期**：2026-12-14
- **阶段**：Phase 3 · 生态兼容增强（提前打通角色卡内嵌美化正则与原生 MVU 变量引擎）
- **状态**：已完成构建与真实卡片（《蓝色小章鱼》《深渊协奏曲》）验证

---

## 一、实测盘点：社区复杂角色卡的 5 大美化与交互机制
通过对用户已导入的《深渊协奏曲（239 条目 V3 复杂 MVU 卡）》与《【Sgw】蓝色小章鱼》源码分析，社区主要通过以下 5 种机制实现表现效果：
1. **内嵌局部正则（`extensions.regex_scripts`）替换 HTML/CSS/JS**：
   - A 类：将 `<SFW>{...}</SFW>`、`<UpdateVariable>` 等数据标签替换成 5KB～22KB 的作者原版 HTML+CSS+JS 卡片；
   - B 类：MVU 占位符替换（如《深渊协奏曲》的 `<StatusPlaceHolderImpl/>` → 164KB `新版状态栏`）。
2. **MVU 变量体系（`MagVarUpdate`）**：世界书 `[InitVar]` 定义初始 YAML/JSON 变量树 → 每轮正文输出 `<UpdateVariable>`（`_.add` / `_.set` / `_.assign` / `_.insert` / `_.remove`）→ 按楼层保存变量快照。
3. **开局交互 UI**：如 `<start>`（13KB）、`<custom_starter_ui>`（40KB），点击卡片按钮触发发消息/改变量。
4. **世界书前缀分层**：如 `[mvu_plot]`（主模型剧情规则）与 `[mvu_update]`（变量更新规则）。
5. **角色卡内嵌深度注释**：`extensions.depth_prompt`。

---

## 二、本次落地的原生打通方案
1. **角色卡内嵌 `regex_scripts` 自动提取与绑定（`server/src/routes/characters.ts`）**：
   - 新导入角色卡时自动提取全部 `extensions.regex_scripts` 并绑定为 `scope = 'character'`；
   - 对已导入的旧角色卡，打开「状态中心」时自动按需补提（也提供 `POST /api/characters/:id/sync-embedded` 手动同步）。
2. **原生 MVU 变量引擎（`server/src/services/mvuEngine.ts` + SQLite `chat_variables` 表）**：
   - 内置轻量 YAML/JSON `[InitVar]` 解析器与无 `eval` 的安全 `<UpdateVariable>` 命令执行器；
   - 变量快照按 `message_id` 外键 `ON DELETE CASCADE` 存储，回档删除楼层自动回滚、开分支自动继承，彻底告别串档。
3. **状态中心原版作者美化渲染 + TavernHelper 兼容垫片（`statusEngine.ts` + `StatusPanel.tsx`）**：
   - 提取状态块时优先套用角色卡绑定的作者 HTML/CSS 美化正则（同时自动识别 `<StatusPlaceHolderImpl/>` 类 MVU 状态栏）；
   - 在沙盒 `iframe` 顶部注入 `window.getVariables()`、`window.getChatMessages()`、`window.triggerSlash('/send ...')` 等兼容垫片，让作者原版美化卡片和交互按钮直接运行，同时主聊天区正文保持绝对干净。
