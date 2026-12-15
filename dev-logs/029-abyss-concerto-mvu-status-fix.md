# 029 - 《深渊协奏曲》实测诊断：MVU Beta `<json_patch>` 与状态栏桥接补齐

## 问题排查（基于真实对话 `9e3de924-b625-42e0-8857-04f70e02761f`）

检查用户实测输出的最新一轮回复（第 2 楼，3766 字符）与状态栏源码（`新版状态栏`，164KB）后，定位到 4 个具体根因：

1. **后端 MVU 引擎未解析 MVU Beta 的 RFC 6902 `<json_patch>` 格式**
   - 《深渊协奏曲》这一轮输出的变量更新块采用的是新版 MVU Beta 格式：
     ```xml
     <update>
       <json_patch>
       [
         { "op": "replace", "path": "/世界信息/时间", "value": { "年": 2025, "月": 5, "日": 14, "时": 17, "分": 5 } },
         ...
       ]
       </json_patch>
     </update>
     ```
   - 原 `applyMvuUpdateBlock` 仅支持经典 `_.set / _.add / _.assign / _.insert / _.remove`，忽略了 `<json_patch>`，导致 `chat_variables` 始终停留在 `[InitVar]` 初始空值（`年:1, 月:1, 日:1, 地点:""`）。
2. **`新版状态栏` 启动脚本调用了 2 个桥接层缺失的 TavernHelper 全局函数**
   - `init()` 第二行即调用 `await waitGlobalInitialized('Mvu')`，且全篇 8 处渲染函数调用 `getAllVariables()`。
   - 此前 `tavernBridge.ts` 仅暴露了 `getVariables`，未暴露 `waitGlobalInitialized` 与 `getAllVariables`，导致 `init()` 在第二行即抛出 `ReferenceError` 并被 `errorCatched(init)` 静默吞掉，整个状态栏（渲染、标签页切换、图片上传按钮）均未初始化。
3. **正文纯净视图未自动隐藏 `<update>` / `<json_patch>` 原始块**
   - `ChatView.tsx` 的 `stripStatusBlocksForCleanView` 仅剥离了 `<UpdateVariable>`，未剥离 `<update>` 与 `<json_patch>`。
4. **`StatusPanel.tsx` 未向 `<SandboxedHtmlFrame>` 传递 `key={activeSnap.id}` 与 `chatId={chatId}`**
   - 切换状态栏子标签页时可能复用旧 iframe 实例，且桥接层内 `CHAT_ID` 为空。

## 改动清单

- `rp-platform/server/src/services/mvuEngine.ts`：
  - 新增 RFC 6902 JSON Pointer 解析与 `<json_patch>` 执行器（支持 `replace` / `add` / `remove`，兼容 JSON 注释与尾逗号容错），与经典 `_.set/add/...` 语法并存。
- `rp-platform/client/src/utils/tavernBridge.ts`：
  - 补充 `window.waitGlobalInitialized`（及 `TavernHelper.waitGlobalInitialized`）与 `window.getAllVariables`（映射到 `getVariables`）。
- `rp-platform/client/src/components/ChatView.tsx` & `rp-platform/server/src/services/statusEngine.ts`：
  - 将 `update`、`json_patch` 加入正文剥离与忽略标签列表，防止原始变量补丁污染正文或误识别为损坏状态卡。
- `rp-platform/client/src/components/StatusPanel.tsx`：
  - 为 `<SandboxedHtmlFrame>` 补充 `key={activeSnap.id}` 与 `chatId={chatId}`。

## 验证

- `npm run build`（client + server）零报错通过。
- 直接使用编译后的 `applyMvuUpdateBlock` 对真实第 2 楼输出进行只读验证：成功将 `世界信息.时间` 更新为 `2025-05-14 17:05`，`地点` 更新为 `港区 圣露琪亚学院 旧馆二楼走廊`，`主角.erosion.desc` 更新为 `侵蚀初显`。
