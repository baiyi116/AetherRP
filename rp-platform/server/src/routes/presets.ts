import { Router } from 'express';
import multer from 'multer';
import { v4 as uuidv4 } from 'uuid';
import { db, getPhase2Config } from '../db/database.js';
import { parseSillyTavernPreset } from '../services/presetEngine.js';
import { syncEmbeddedScriptsForPreset } from '../services/scriptEngine.js';
import { decodeUploadFilename } from '../services/filenameUtil.js';
import type { Preset } from '../types/models.js';

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024 } });
export const presetsRouter = Router();

// One-time safe repair for any previously imported mojibake preset filenames
for (const r of db.prepare('SELECT id, name FROM presets').all() as Array<{ id: string; name: string }>) {
  const fixed = decodeUploadFilename(r.name);
  if (fixed !== r.name) {
    db.prepare('UPDATE presets SET name = ? WHERE id = ?').run(fixed, r.id);
  }
}

export function mapPresetRow(row: any): Preset {
  return {
    id: row.id,
    name: row.name,
    isActive: Boolean(row.is_active),
    temperature: Number(row.temperature),
    topP: Number(row.top_p),
    maxTokens: Number(row.max_tokens),
    prompts: JSON.parse(row.prompts || '[]'),
    rawPresetJson: row.raw_preset_json,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

presetsRouter.get('/', (_req, res) => {
  const rows = db.prepare('SELECT * FROM presets ORDER BY is_active DESC, updated_at DESC').all();
  res.json(rows.map(mapPresetRow));
});

presetsRouter.post('/import', upload.single('file'), (req, res) => {
  try {
    if (!req.file) {
      res.status(400).json({ error: '请上传 SillyTavern 预设 JSON 文件' });
      return;
    }
    const rawStr = req.file.buffer.toString('utf8');
    const raw = JSON.parse(rawStr);
    const fallbackName = decodeUploadFilename(req.file.originalname).replace(/\.json$/i, '');
    const parsed = parseSillyTavernPreset(raw, fallbackName);
    const id = uuidv4();
    const now = new Date().toISOString();

    db.prepare(
      'INSERT INTO presets (id, name, is_active, temperature, top_p, max_tokens, prompts, raw_preset_json, created_at, updated_at) VALUES (?, ?, 0, ?, ?, ?, ?, ?, ?, ?)'
    ).run(
      id,
      parsed.name,
      parsed.temperature,
      parsed.topP,
      parsed.maxTokens,
      JSON.stringify(parsed.prompts),
      rawStr,
      now,
      now
    );

    if (getPhase2Config().scripts?.autoExtractOnImport !== false) {
      syncEmbeddedScriptsForPreset(id, rawStr);
    }

    // Auto-extract preset-embedded regex scripts (e.g. Kemini Aether-fr's 18 regex_scripts / SPreset RegexBinding)
    const embeddedRegexes: any[] = [];
    if (Array.isArray(raw?.extensions?.regex_scripts)) {
      embeddedRegexes.push(...raw.extensions.regex_scripts);
    }
    if (Array.isArray(raw?.extensions?.SPreset?.RegexBinding?.regexes)) {
      embeddedRegexes.push(...raw.extensions.SPreset.RegexBinding.regexes);
    }
    const seenRegexNames = new Set<string>();
    for (const r of embeddedRegexes) {
      if (!r || !r.findRegex) continue;
      const rName = String(r.scriptName || r.name || '预设内置正则').trim();
      const dedupKey = `${rName}::${r.findRegex}`;
      if (seenRegexNames.has(dedupKey)) continue;
      seenRegexNames.add(dedupKey);
      const placement = Array.isArray(r.placement) && r.placement.length > 0 ? r.placement : [2];
      db.prepare(
        'INSERT INTO regex_rules (id, name, find_regex, replace_string, enabled, placement, markdown_only, prompt_only, scope, target_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(
        uuidv4(),
        rName,
        String(r.findRegex),
        String(r.replaceString ?? ''),
        r.disabled ? 0 : 1,
        JSON.stringify(placement),
        r.markdownOnly ? 1 : 0,
        r.promptOnly ? 1 : 0,
        'preset',
        id,
        now
      );
    }

    const row = db.prepare('SELECT * FROM presets WHERE id = ?').get(id);
    res.status(201).json(mapPresetRow(row));
  } catch (err: any) {
    res.status(400).json({ error: err?.message || '预设导入失败' });
  }
});

presetsRouter.post('/', (req, res) => {
  const b = req.body || {};
  const id = uuidv4();
  const now = new Date().toISOString();
  db.prepare(
    'INSERT INTO presets (id, name, is_active, temperature, top_p, max_tokens, prompts, raw_preset_json, created_at, updated_at) VALUES (?, ?, 0, ?, ?, ?, ?, NULL, ?, ?)'
  ).run(
    id,
    String(b.name || '新空白预设').trim() || '新空白预设',
    Number(b.temperature ?? 1.0),
    Number(b.topP ?? 0.95),
    Number(b.maxTokens ?? 4096),
    JSON.stringify(Array.isArray(b.prompts) ? b.prompts : []),
    now,
    now
  );
  const row = db.prepare('SELECT * FROM presets WHERE id = ?').get(id);
  res.status(201).json(mapPresetRow(row));
});

presetsRouter.put('/:id/activate', (req, res) => {
  const existing = db.prepare('SELECT id FROM presets WHERE id = ?').get(req.params.id);
  if (!existing) {
    res.status(404).json({ error: '预设不存在' });
    return;
  }
  db.prepare('UPDATE presets SET is_active = 0').run();
  db.prepare('UPDATE presets SET is_active = 1 WHERE id = ?').run(req.params.id);
  const row = db.prepare('SELECT * FROM presets WHERE id = ?').get(req.params.id);
  res.json(mapPresetRow(row));
});

presetsRouter.put('/:id', (req, res) => {
  const existing = db.prepare('SELECT * FROM presets WHERE id = ?').get(req.params.id) as any;
  if (!existing) {
    res.status(404).json({ error: '预设不存在' });
    return;
  }
  const b = req.body || {};
  const now = new Date().toISOString();
  db.prepare(
    'UPDATE presets SET name = ?, temperature = ?, top_p = ?, max_tokens = ?, prompts = ?, updated_at = ? WHERE id = ?'
  ).run(
    b.name ?? existing.name,
    b.temperature ?? existing.temperature,
    b.topP ?? existing.top_p,
    b.maxTokens ?? existing.max_tokens,
    b.prompts ? JSON.stringify(b.prompts) : existing.prompts,
    now,
    req.params.id
  );
  const row = db.prepare('SELECT * FROM presets WHERE id = ?').get(req.params.id);
  res.json(mapPresetRow(row));
});

presetsRouter.post('/:id/duplicate', (req, res) => {
  const existing = db.prepare('SELECT * FROM presets WHERE id = ?').get(req.params.id) as any;
  if (!existing) {
    res.status(404).json({ error: '预设不存在' });
    return;
  }
  const id = uuidv4();
  const now = new Date().toISOString();
  db.prepare(
    'INSERT INTO presets (id, name, is_active, temperature, top_p, max_tokens, prompts, raw_preset_json, created_at, updated_at) VALUES (?, ?, 0, ?, ?, ?, ?, ?, ?, ?)'
  ).run(
    id,
    `${existing.name} (副本)`,
    existing.temperature,
    existing.top_p,
    existing.max_tokens,
    existing.prompts,
    existing.raw_preset_json,
    now,
    now
  );
  const row = db.prepare('SELECT * FROM presets WHERE id = ?').get(id);
  res.status(201).json(mapPresetRow(row));
});

presetsRouter.get('/:id/linked-assets', (req, res) => {
  const presetId = req.params.id;
  const regexRules = db
    .prepare("SELECT id, name FROM regex_rules WHERE scope = 'preset' AND target_id = ?")
    .all(presetId) as Array<{ id: string; name: string }>;
  const scripts = db
    .prepare("SELECT id, name FROM scripts WHERE scope = 'preset' AND target_id = ?")
    .all(presetId) as Array<{ id: string; name: string }>;
  const statusTemplates = db
    .prepare("SELECT id, name FROM status_templates WHERE scope = 'preset' AND target_id = ?")
    .all(presetId) as Array<{ id: string; name: string }>;
  const plugins = db
    .prepare("SELECT id, name, icon FROM plugins WHERE scope = 'preset' AND target_id = ?")
    .all(presetId) as Array<{ id: string; name: string; icon: string }>;
  res.json({ regexRules, scripts, statusTemplates, plugins });
});

presetsRouter.delete('/:id', (req, res) => {
  const presetId = req.params.id;
  const existing = db.prepare('SELECT name FROM presets WHERE id = ?').get(presetId) as { name: string } | undefined;
  const legacyJson = JSON.stringify({
    sourceType: 'preset',
    sourceName: existing?.name || '已删除预设',
    deletedAt: new Date().toISOString(),
  });
  const b = (req.body && typeof req.body === 'object' ? req.body : {}) as {
    selective?: boolean;
    deleteRegexIds?: string[];
    deleteScriptIds?: string[];
    deleteStatusTemplateIds?: string[];
    deletePluginIds?: string[];
  };

  if (b.selective) {
    const delRegex = new Set(b.deleteRegexIds || []);
    for (const r of db.prepare("SELECT id FROM regex_rules WHERE scope = 'preset' AND target_id = ?").all(presetId) as any[]) {
      if (delRegex.has(r.id)) db.prepare('DELETE FROM regex_rules WHERE id = ?').run(r.id);
      else
        db.prepare("UPDATE regex_rules SET scope = 'orphaned', target_id = NULL, enabled = 0, legacy_info = ? WHERE id = ?").run(
          legacyJson,
          r.id
        );
    }
    const delScripts = new Set(b.deleteScriptIds || []);
    for (const s of db.prepare("SELECT id FROM scripts WHERE scope = 'preset' AND target_id = ?").all(presetId) as any[]) {
      if (delScripts.has(s.id)) db.prepare('DELETE FROM scripts WHERE id = ?').run(s.id);
      else
        db.prepare("UPDATE scripts SET scope = 'orphaned', target_id = NULL, enabled = 0, legacy_info = ? WHERE id = ?").run(
          legacyJson,
          s.id
        );
    }
    const delTpl = new Set(b.deleteStatusTemplateIds || []);
    for (const t of db.prepare("SELECT id FROM status_templates WHERE scope = 'preset' AND target_id = ?").all(presetId) as any[]) {
      if (delTpl.has(t.id)) db.prepare('DELETE FROM status_templates WHERE id = ?').run(t.id);
      else
        db.prepare("UPDATE status_templates SET scope = 'orphaned', target_id = NULL, enabled = 0, legacy_info = ? WHERE id = ?").run(
          legacyJson,
          t.id
        );
    }
    const delPl = new Set(b.deletePluginIds || []);
    for (const p of db.prepare("SELECT id FROM plugins WHERE scope = 'preset' AND target_id = ?").all(presetId) as any[]) {
      if (delPl.has(p.id)) db.prepare('DELETE FROM plugins WHERE id = ?').run(p.id);
      else
        db.prepare("UPDATE plugins SET scope = 'orphaned', target_id = NULL, enabled = 0, legacy_info = ? WHERE id = ?").run(
          legacyJson,
          p.id
        );
    }
  } else {
    db.prepare("DELETE FROM scripts WHERE scope = 'preset' AND target_id = ?").run(presetId);
    db.prepare("DELETE FROM regex_rules WHERE scope = 'preset' AND target_id = ?").run(presetId);
    db.prepare("DELETE FROM status_templates WHERE scope = 'preset' AND target_id = ?").run(presetId);
    db.prepare("DELETE FROM plugins WHERE scope = 'preset' AND target_id = ?").run(presetId);
  }
  db.prepare('DELETE FROM presets WHERE id = ?').run(presetId);
  res.json({ ok: true });
});
