import { Router } from 'express';
import multer from 'multer';
import { v4 as uuidv4 } from 'uuid';
import { db, getModelRouterConfig, getPhase2Config, savePhase2Config } from '../db/database.js';
import {
  extractTavernHelperScripts,
  mapScriptRow,
  rescanAllEmbeddedScripts,
} from '../services/scriptEngine.js';
import { completeAssistantTask, resolveEndpoint } from '../services/llmClient.js';
import type { ScriptScope } from '../types/models.js';

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });
export const scriptsRouter = Router();

function buildNameLookup() {
  const chars = new Map<string, string>();
  const presets = new Map<string, string>();
  for (const r of db.prepare('SELECT id, name FROM characters').all() as Array<{ id: string; name: string }>) {
    chars.set(r.id, r.name);
  }
  for (const r of db.prepare('SELECT id, name FROM presets').all() as Array<{ id: string; name: string }>) {
    presets.set(r.id, r.name);
  }
  return { chars, presets };
}

// List all scripts (optional filters: scope, targetId)
scriptsRouter.get('/', (req, res) => {
  const scope = req.query.scope ? String(req.query.scope) : null;
  const targetId = req.query.targetId ? String(req.query.targetId) : null;

  let rows: any[];
  if (scope && targetId) {
    rows = db
      .prepare('SELECT * FROM scripts WHERE scope = ? AND target_id = ? ORDER BY updated_at DESC')
      .all(scope, targetId);
  } else if (scope) {
    rows = db.prepare('SELECT * FROM scripts WHERE scope = ? ORDER BY updated_at DESC').all(scope);
  } else {
    rows = db.prepare('SELECT * FROM scripts ORDER BY scope ASC, updated_at DESC').all();
  }

  const lookup = buildNameLookup();
  res.json(rows.map((r) => mapScriptRow(r, lookup)));
});

// Get scripts applicable to a specific chat (respects globalDisabled master mute!)
scriptsRouter.get('/for-chat/:chatId', (req, res) => {
  const cfg = getPhase2Config();
  if (cfg.scripts?.globalDisabled) {
    res.json({ globalDisabled: true, scripts: [] });
    return;
  }

  const chat = db
    .prepare('SELECT id, character_id, preset_id FROM chats WHERE id = ?')
    .get(req.params.chatId) as { id: string; character_id: string; preset_id: string | null } | undefined;
  if (!chat) {
    res.status(404).json({ error: '对话不存在' });
    return;
  }

  let effectivePresetId = chat.preset_id;
  if (!effectivePresetId) {
    const activePreset = db.prepare('SELECT id FROM presets WHERE is_active = 1 LIMIT 1').get() as
      | { id: string }
      | undefined;
    effectivePresetId = activePreset?.id || null;
  }

  const rows = db
    .prepare(
      `SELECT * FROM scripts
       WHERE enabled = 1 AND (
         scope = 'global'
         OR (scope = 'character' AND target_id = ?)
         OR (scope = 'preset' AND target_id = ?)
       )
       ORDER BY scope ASC, created_at ASC`
    )
    .all(chat.character_id, effectivePresetId || '__none__');

  const lookup = buildNameLookup();
  res.json({
    globalDisabled: false,
    scripts: rows.map((r) => mapScriptRow(r, lookup)),
  });
});

// Quick toggle for global master mute switch
scriptsRouter.put('/global-mute', (req, res) => {
  const globalDisabled = Boolean(req.body?.globalDisabled);
  const cfg = getPhase2Config();
  cfg.scripts = {
    ...cfg.scripts,
    globalDisabled,
  };
  savePhase2Config(cfg);
  res.json({ ok: true, globalDisabled });
});

// Create a script manually
scriptsRouter.post('/', (req, res) => {
  const b = req.body || {};
  const id = uuidv4();
  const now = new Date().toISOString();
  const scope: ScriptScope = b.scope === 'character' || b.scope === 'preset' ? b.scope : 'global';
  const targetId = scope === 'global' ? null : b.targetId || null;

  db.prepare(
    `INSERT INTO scripts (
      id, external_id, name, info, content, enabled, scope, target_id, source,
      buttons_enabled, buttons, data, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    String(b.externalId || ''),
    String(b.name || '新脚本').trim() || '新脚本',
    String(b.info || ''),
    String(b.content || ''),
    b.enabled === false ? 0 : 1,
    scope,
    targetId,
    b.source || 'manual',
    b.buttonsEnabled ? 1 : 0,
    JSON.stringify(Array.isArray(b.buttons) ? b.buttons : []),
    JSON.stringify(b.data && typeof b.data === 'object' ? b.data : {}),
    now,
    now
  );

  const row = db.prepare('SELECT * FROM scripts WHERE id = ?').get(id);
  res.status(201).json(mapScriptRow(row, buildNameLookup()));
});

// Import TavernHelper JSON script file(s)
scriptsRouter.post('/import', upload.single('file'), (req, res) => {
  try {
    let rawObj: any;
    if (req.file) {
      rawObj = JSON.parse(req.file.buffer.toString('utf8'));
    } else if (req.body && Object.keys(req.body).length > 0) {
      rawObj = req.body;
    } else {
      res.status(400).json({ error: '请上传 TavernHelper JSON 脚本文件' });
      return;
    }

    const scopeRaw = String(req.body?.scope || req.query.scope || 'global');
    const scope: ScriptScope = scopeRaw === 'character' || scopeRaw === 'preset' ? scopeRaw : 'global';
    const targetId = scope === 'global' ? null : String(req.body?.targetId || req.query.targetId || '') || null;

    const parsed = extractTavernHelperScripts(rawObj);
    if (parsed.length === 0) {
      res.status(400).json({ error: '未在文件中识别到有效的酒馆助手脚本结构' });
      return;
    }

    const now = new Date().toISOString();
    const createdIds: string[] = [];
    for (const s of parsed) {
      const id = uuidv4();
      db.prepare(
        `INSERT INTO scripts (
          id, external_id, name, info, content, enabled, scope, target_id, source,
          buttons_enabled, buttons, data, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'tavern_helper_import', ?, ?, ?, ?, ?)`
      ).run(
        id,
        s.externalId,
        s.name,
        s.info,
        s.content,
        s.enabled ? 1 : 0,
        scope,
        targetId,
        s.buttonsEnabled ? 1 : 0,
        JSON.stringify(s.buttons),
        JSON.stringify(s.data),
        now,
        now
      );
      createdIds.push(id);
    }

    const lookup = buildNameLookup();
    const rows = createdIds.map((id) =>
      mapScriptRow(db.prepare('SELECT * FROM scripts WHERE id = ?').get(id), lookup)
    );
    res.status(201).json({ count: rows.length, scripts: rows });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || '脚本导入失败' });
  }
});

// Rescan all existing characters and presets to extract embedded tavern_helper scripts
scriptsRouter.post('/rescan', (_req, res) => {
  const result = rescanAllEmbeddedScripts();
  const lookup = buildNameLookup();
  const scripts = db
    .prepare('SELECT * FROM scripts ORDER BY scope ASC, updated_at DESC')
    .all()
    .map((r) => mapScriptRow(r, lookup));
  res.json({ ...result, scripts });
});

// Update a script
scriptsRouter.put('/:id', (req, res) => {
  const existing = db.prepare('SELECT * FROM scripts WHERE id = ?').get(req.params.id) as any;
  if (!existing) {
    res.status(404).json({ error: '脚本不存在' });
    return;
  }

  const b = req.body || {};
  const now = new Date().toISOString();
  const nextScope: ScriptScope =
    b.scope === 'global' || b.scope === 'character' || b.scope === 'preset' || b.scope === 'orphaned'
      ? b.scope
      : existing.scope;
  const nextTargetId =
    nextScope === 'global' || nextScope === 'orphaned' ? null : b.targetId !== undefined ? b.targetId : existing.target_id;
  const nextEnabled =
    nextScope === 'orphaned' ? 0 : b.enabled !== undefined ? (b.enabled ? 1 : 0) : existing.enabled;
  const nextLegacyInfo = nextScope === 'orphaned' ? existing.legacy_info ?? null : null;

  db.prepare(
    `UPDATE scripts SET
      name = ?, info = ?, content = ?, enabled = ?, scope = ?, target_id = ?, legacy_info = ?,
      buttons_enabled = ?, buttons = ?, data = ?, updated_at = ?
     WHERE id = ?`
  ).run(
    b.name !== undefined ? String(b.name) : existing.name,
    b.info !== undefined ? String(b.info) : existing.info,
    b.content !== undefined ? String(b.content) : existing.content,
    nextEnabled,
    nextScope,
    nextTargetId,
    nextLegacyInfo,
    b.buttonsEnabled !== undefined ? (b.buttonsEnabled ? 1 : 0) : existing.buttons_enabled,
    b.buttons !== undefined ? JSON.stringify(b.buttons) : existing.buttons,
    b.data !== undefined ? JSON.stringify(b.data) : existing.data,
    now,
    req.params.id
  );

  const row = db.prepare('SELECT * FROM scripts WHERE id = ?').get(req.params.id);
  res.json(mapScriptRow(row, buildNameLookup()));
});

// Export a script as TavernHelper-compatible JSON
scriptsRouter.get('/:id/export', (req, res) => {
  const row = db.prepare('SELECT * FROM scripts WHERE id = ?').get(req.params.id) as any;
  if (!row) {
    res.status(404).json({ error: '脚本不存在' });
    return;
  }
  const item = mapScriptRow(row);
  const payload = {
    type: 'script',
    enabled: item.enabled,
    name: item.name,
    id: item.externalId || item.id,
    content: item.content,
    info: item.info,
    button: {
      enabled: item.buttonsEnabled,
      buttons: item.buttons,
    },
    data: item.data,
  };
  const safeName = item.name.replace(/[\\/:*?"<>|]/g, '_');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(safeName + '.json')}`);
  res.send(JSON.stringify(payload, null, 2));
});

// AI Compatibility Diagnosis & Migration Advice via Assistant Model
scriptsRouter.post('/:id/diagnose', async (req, res) => {
  try {
    const row = db.prepare('SELECT * FROM scripts WHERE id = ?').get(req.params.id) as any;
    if (!row) {
      res.status(404).json({ error: '脚本不存在' });
      return;
    }
    const item = mapScriptRow(row);
    const routerCfg = getModelRouterConfig();
    const endpoint = resolveEndpoint(routerCfg, 'assistant');
    const codePreview = item.content.slice(0, 6000);

    const report = await completeAssistantTask({
      endpoint,
      systemPrompt: `你是 AetherRP 平台的脚本兼容性与架构顾问。用户导入了一个 SillyTavern（酒馆助手 TavernHelper）脚本。
AetherRP 已原生内置以下能力：
1. 原生 MVU (<UpdateVariable>) 变量引擎与楼层回溯
2. 4层世界书引擎（常驻/关键词/语义/AI策展）
3. 双轨记忆中心（事件+实体+防全知+对话专属沉淀）
4. 开放状态中心（自动提取状态栏标签+作者CSS正则美化+独立LLM分析）
5. 导演中枢（6维实时大纲、世界时钟、前置裁判思维链、动静杀八股、实时联网搜索）
6. 独立正则模块（自动提取角色卡/预设内置正则）

请用简洁清晰的中文输出三段内容：
1) **脚本作用**：一句话总结这个脚本原本在 SillyTavern 里做什么。
2) **是否与 AetherRP 原生功能重叠**：给出明确建议（“建议关闭并改用原生功能” / “建议保留开启” / “部分功能可替代”）。
3) **兼容性与注意点**：指出它依赖的外部 CDN、DOM 注入或特殊 TavernHelper API 是否在沙箱中受限，以及简明替代方案。`,
      userPrompt: `脚本名称：${item.name}\n来源作用域：${item.scope}\n说明：${item.info || '（无）'}\n代码（前6000字）：\n\`\`\`javascript\n${codePreview}\n\`\`\``,
      maxTokens: 2048,
      temperature: 0.3,
    });

    res.json({ ok: true, report });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'AI 诊断失败' });
  }
});

// AI Migration Preview: convert a TavernHelper script into a native StatusTemplate or AetherSDK Plugin
// Automatically inherits original script's scope, targetId, and character's linkedLorebookId!
scriptsRouter.post('/:id/migrate-preview', async (req, res) => {
  try {
    const row = db.prepare('SELECT * FROM scripts WHERE id = ?').get(req.params.id) as any;
    if (!row) {
      res.status(404).json({ error: '脚本不存在' });
      return;
    }
    const lookup = buildNameLookup();
    const item = mapScriptRow(row, lookup);
    const target: 'status_template' | 'plugin' =
      req.body?.target === 'status_template' || req.body?.target === 'plugin'
        ? req.body.target
        : item.migrationCandidate?.target || 'plugin';

    // Inherit linkedLorebookId if script belongs to a character with a bound lorebook
    let inheritedLorebookId: string | null = null;
    if (item.scope === 'character' && item.targetId) {
      const charRow = db
        .prepare('SELECT linked_lorebook_id FROM characters WHERE id = ?')
        .get(item.targetId) as { linked_lorebook_id: string | null } | undefined;
      inheritedLorebookId = charRow?.linked_lorebook_id || null;
    }

    const routerCfg = getModelRouterConfig();
    const endpoint = resolveEndpoint(routerCfg, 'assistant');
    const codePreview = item.content.slice(0, 7000);

    const systemPrompt =
      target === 'status_template'
        ? `你是 AetherRP 迁移工程师。请把用户提供的 SillyTavern 酒馆助手脚本转换为 AetherRP 原生「独立状态模板」。
严格只输出一个合法 JSON 对象（不要任何多余说明）：
{
  "name": "简洁中文状态模板名",
  "description": "一句话说明此状态面板追踪什么",
  "tagPatterns": ["若原脚本也对应正文标签则填标签名，否则留空数组"],
  "analysisPrompt": "给后台状态分析官的清晰规则说明：需要从对话追踪哪些字段、输出怎样的扁平/嵌套 JSON 结构",
  "renderHtml": "可选的暗色主题 HTML/CSS 展示模板（可用 {{data}} 或直接留空使用原生卡片渲染）",
  "summary": "向用户解释本次迁移保留了哪些核心功能"
}`
        : `你是 AetherRP 迁移工程师。请把用户提供的 SillyTavern 酒馆助手脚本转换为标准 AetherRP 沙箱扩展插件（使用 window.AetherSDK）。
window.AetherSDK 可用接口：
- AetherSDK.getContext() -> { chatId, characterName, userName, messageCount, lastMessage, variables }
- AetherSDK.getVariables() -> 当前 MVU 变量对象
- AetherSDK.setInput(text) / AetherSDK.sendMessage(text) / AetherSDK.showToast(msg)
- AetherSDK.storage.get(key) / AetherSDK.storage.set(key, value)
- AetherSDK.on('chat_updated', ctx => ...)

为了避免 HTML 转义错误，请严格按以下两段格式输出（不要把 HTML 塞进 JSON 字符串里）：
第一段：用 \`\`\`json 代码块输出插件元数据：
\`\`\`json
{
  "name": "简洁中文插件名",
  "icon": "单个合适 Emoji",
  "description": "一句话说明插件功能",
  "slot": "floating_widget",
  "permissions": ["read_chat", "set_input", "send_message", "read_variables", "storage"],
  "summary": "向用户解释本次迁移保留和适配了哪些核心功能"
}
\`\`\`
（slot 可选 floating_widget / side_tab / toolbar_button）

第二段：紧接着用 \`\`\`html 代码块输出完整自包含的暗色主题插件 HTML（背景 #121216，文字 #e4e4e7，精简实用，使用 window.AetherSDK 实现原脚本核心交互）：
\`\`\`html
<!doctype html>
...
\`\`\``;

    const raw = await completeAssistantTask({
      endpoint,
      systemPrompt,
      userPrompt: `原脚本名：${item.name}\n原作用域：${item.scope}${item.targetName ? ` (${item.targetName})` : ''}\n说明：${item.info || '无'}\n按钮配置：${JSON.stringify(item.buttons)}\n代码：\n\`\`\`javascript\n${codePreview}\n\`\`\``,
      temperature: 0.25,
      maxTokens: 8192,
    });

    // Robust extraction: separate ```json and ```html blocks (avoids HTML-in-JSON SyntaxError!)
    const jsonBlockMatch = raw.match(/```json\s*([\s\S]*?)```/i);
    const htmlBlockMatch = raw.match(/```html\s*([\s\S]*?)```/i);

    let parsed: Record<string, any> | null = null;
    const jsonCandidate = jsonBlockMatch
      ? jsonBlockMatch[1].trim()
      : raw.replace(/```html[\s\S]*?```/gi, '').replace(/```(?:json)?/gi, '').trim();
    const first = jsonCandidate.indexOf('{');
    const last = jsonCandidate.lastIndexOf('}');
    if (first !== -1 && last > first) {
      const slice = jsonCandidate.slice(first, last + 1);
      try {
        parsed = JSON.parse(slice);
      } catch {
        try {
          parsed = JSON.parse(slice.replace(/,\s*([}\]])/g, '$1'));
        } catch {
          parsed = null;
        }
      }
    }

    const extractedHtml = htmlBlockMatch ? htmlBlockMatch[1].trim() : '';

    if (!parsed && !(target === 'plugin' && extractedHtml)) {
      res.status(400).json({ error: `AI 未返回有效的迁移结构，请重试（返回前120字：${raw.slice(0, 120)}）` });
      return;
    }

    const meta = parsed || {};
    const draft =
      target === 'status_template'
        ? {
            name: String(meta.name || `${item.name}（原生版）`),
            description: String(meta.description || item.info || ''),
            mode: 'independent_llm' as const,
            tagPatterns: Array.isArray(meta.tagPatterns) ? meta.tagPatterns.map(String) : [],
            linkedLorebookId: inheritedLorebookId,
            analysisPrompt: String(meta.analysisPrompt || ''),
            renderHtml: String(extractedHtml || meta.renderHtml || ''),
            scope: item.scope,
            targetId: item.targetId,
            targetName: item.targetName,
            summary: String(meta.summary || '已生成原生状态模板草稿'),
          }
        : {
            name: String(meta.name || `${item.name}（插件版）`),
            icon: String(meta.icon || '🧩').slice(0, 4),
            description: String(meta.description || item.info || ''),
            slot: ['floating_widget', 'side_tab', 'toolbar_button'].includes(meta.slot)
              ? meta.slot
              : 'floating_widget',
            permissions: Array.isArray(meta.permissions)
              ? meta.permissions
              : ['read_chat', 'set_input', 'read_variables', 'storage'],
            htmlContent: String(extractedHtml || meta.htmlContent || ''),
            scope: item.scope,
            targetId: item.targetId,
            targetName: item.targetName,
            summary: String(meta.summary || '已生成 AetherSDK 扩展插件草稿'),
          };

    res.json({ ok: true, target, draft });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || '生成迁移预览失败' });
  }
});

// Apply approved migration draft into status_templates or plugins (preserving scope/targetId/lorebook binding)
scriptsRouter.post('/:id/migrate-apply', (req, res) => {
  const row = db.prepare('SELECT * FROM scripts WHERE id = ?').get(req.params.id) as any;
  if (!row) {
    res.status(404).json({ error: '原脚本不存在' });
    return;
  }

  const target = req.body?.target;
  const draft = req.body?.draft || {};
  const disableOriginal = req.body?.disableOriginal !== false;
  const now = new Date().toISOString();
  const scope = draft.scope === 'character' || draft.scope === 'preset' ? draft.scope : row.scope || 'global';
  const targetId = scope === 'global' ? null : draft.targetId !== undefined ? draft.targetId : row.target_id || null;

  let createdId = '';
  if (target === 'status_template') {
    createdId = uuidv4();
    db.prepare(
      `INSERT INTO status_templates (
        id, name, description, mode, tag_patterns, linked_lorebook_id, analysis_prompt, render_html, enabled, scope, target_id, created_at, updated_at
      ) VALUES (?, ?, ?, 'independent_llm', ?, ?, ?, ?, 1, ?, ?, ?, ?)`
    ).run(
      createdId,
      String(draft.name || `${row.name}（原生版）`),
      String(draft.description || ''),
      JSON.stringify(Array.isArray(draft.tagPatterns) ? draft.tagPatterns : []),
      draft.linkedLorebookId || null,
      String(draft.analysisPrompt || ''),
      String(draft.renderHtml || ''),
      scope,
      targetId,
      now,
      now
    );
  } else if (target === 'plugin') {
    createdId = uuidv4();
    const manifestId = `migrated-${createdId.slice(0, 8)}`;
    const slot = ['floating_widget', 'side_tab', 'toolbar_button'].includes(draft.slot)
      ? draft.slot
      : 'floating_widget';
    const perms = Array.isArray(draft.permissions) ? draft.permissions : ['read_chat', 'set_input', 'storage'];
    db.prepare(
      `INSERT INTO plugins (
        id, manifest_id, name, version, author, description, icon, enabled, slot, scope, target_id,
        permissions, html_content, storage_data, is_builtin, created_at, updated_at
      ) VALUES (?, ?, ?, '1.0.0', 'Migrated from Script', ?, ?, 1, ?, ?, ?, ?, ?, '{}', 0, ?, ?)`
    ).run(
      createdId,
      manifestId,
      String(draft.name || `${row.name}（插件版）`),
      String(draft.description || ''),
      String(draft.icon || '🧩').slice(0, 4),
      slot,
      scope,
      targetId,
      JSON.stringify(perms),
      String(draft.htmlContent || ''),
      now,
      now
    );
  } else {
    res.status(400).json({ error: '无效的迁移目标 target' });
    return;
  }

  if (disableOriginal) {
    db.prepare('UPDATE scripts SET enabled = 0, updated_at = ? WHERE id = ?').run(now, row.id);
  }

  res.status(201).json({
    ok: true,
    target,
    createdId,
    disabledOriginal: disableOriginal,
    scope,
    targetId,
  });
});

// Delete a script
scriptsRouter.delete('/:id', (req, res) => {
  db.prepare('DELETE FROM scripts WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});
