# 036 - 关联资源勾选删除（角色卡/预设/世界书）与角色卡原地更新功能

## 改动清单

1. **后端关联资源检测与按勾选选择性删除**（`characters.ts` / `presets.ts` / `lorebooks.ts`）
   - 新增 `GET /api/characters/:id/linked-assets`、`GET /api/presets/:id/linked-assets`、`GET /api/lorebooks/:id/linked-assets`，返回关联的世界书（含是否被其他角色/人设共用的提醒）、正则规则、脚本、状态栏模板（含从脚本迁移而来）、扩展插件（含从脚本迁移而来）以及对话数/引用方。
   - 升级三条 `DELETE` 接口支持 `selective: true` 按用户勾选清单精准删除；**未勾选保留的资源自动解绑转为 `global`（不再变成孤儿），被删世界书自动从所有角色卡/人设/对话中干净解绑**。
2. **后端角色卡原地更新接口**（`POST /api/characters/:id/update-card`）
   - 上传新版 PNG/JSON 角色卡原地升级同一 `character.id`，**完整保留该角色全部历史对话与自定义标签**。
   - 支持 3 种世界书策略：`replace`（导入新版并替换绑定，同时可选清理旧世界书）、`keep`（保留原版世界书绑定）、`append`（保留原版并追加绑定新版）。
   - 支持分别勾选是否同步更新头像（PNG）、内置正则与内置脚本。
3. **前端统一弹窗组件与管理器接入**
   - 新增 `DeleteWithAssetsModal.tsx`（通用关联资源勾选删除弹窗，支持按类全选/全不选、共用世界书警示），已接入 `CharacterManager`、`PresetManager`、`LorebookManager`。
   - 新增 `UpdateCharacterModal.tsx`（角色卡版本更新弹窗），在 `CharacterManager` 详情顶栏新增「更新角色卡」入口。

## 验证

- `npm run build`（client + server）零报错通过。
