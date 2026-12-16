import { Router } from 'express';
import multer from 'multer';
import { v4 as uuidv4 } from 'uuid';
import { db } from '../db/database.js';
import { parseSillyTavernRegex } from '../services/regexEngine.js';
import type { RegexRule } from '../types/models.js';

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });
export const regexRouter = Router();

export function mapRegexRow(row: any): RegexRule {
  return {
    id: row.id,
    name: row.name,
    findRegex: row.find_regex,
    replaceString: row.replace_string,
    enabled: Boolean(row.enabled),
    placement: JSON.parse(row.placement || '[2]'),
    markdownOnly: Boolean(row.markdown_only),
    promptOnly: Boolean(row.prompt_only),
    scope:
      row.scope === 'preset' || row.scope === 'character' || row.scope === 'orphaned' ? row.scope : 'global',
    targetId: row.target_id || null,
    legacyInfo: row.legacy_info ? JSON.parse(row.legacy_info) : null,
    createdAt: row.created_at,
  };
}

regexRouter.get('/', (_req, res) => {
  const rows = db.prepare('SELECT * FROM regex_rules ORDER BY created_at DESC').all();
  res.json(rows.map(mapRegexRow));
});

regexRouter.post('/import', upload.single('file'), (req, res) => {
  try {
    if (!req.file) {
      res.status(400).json({ error: '请上传正则 JSON 文件' });
      return;
    }
    const raw = JSON.parse(req.file.buffer.toString('utf8'));
    const parsedList = parseSillyTavernRegex(raw);
    const now = new Date().toISOString();
    const created: RegexRule[] = [];

    const scope = req.body?.scope === 'preset' || req.body?.scope === 'character' ? req.body.scope : 'global';
    const targetId = req.body?.targetId || null;

    for (const r of parsedList) {
      const id = uuidv4();
      db.prepare(
        'INSERT INTO regex_rules (id, name, find_regex, replace_string, enabled, placement, markdown_only, prompt_only, scope, target_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(
        id,
        r.name,
        r.findRegex,
        r.replaceString,
        r.enabled ? 1 : 0,
        JSON.stringify(r.placement),
        r.markdownOnly ? 1 : 0,
        r.promptOnly ? 1 : 0,
        scope,
        targetId,
        now
      );
      const row = db.prepare('SELECT * FROM regex_rules WHERE id = ?').get(id);
      created.push(mapRegexRow(row));
    }
    res.status(201).json(created);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || '正则导入失败' });
  }
});

regexRouter.post('/', (req, res) => {
  const id = uuidv4();
  const now = new Date().toISOString();
  const b = req.body || {};
  const scope = b.scope === 'preset' || b.scope === 'character' ? b.scope : 'global';
  db.prepare(
    'INSERT INTO regex_rules (id, name, find_regex, replace_string, enabled, placement, markdown_only, prompt_only, scope, target_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(
    id,
    b.name || '新正则规则',
    b.findRegex || '',
    b.replaceString || '',
    b.enabled !== false ? 1 : 0,
    JSON.stringify(b.placement || [2]),
    b.markdownOnly !== false ? 1 : 0,
    b.promptOnly ? 1 : 0,
    scope,
    scope === 'global' ? null : b.targetId || null,
    now
  );
  const row = db.prepare('SELECT * FROM regex_rules WHERE id = ?').get(id);
  res.status(201).json(mapRegexRow(row));
});

regexRouter.put('/:id', (req, res) => {
  const existing = db.prepare('SELECT * FROM regex_rules WHERE id = ?').get(req.params.id) as any;
  if (!existing) {
    res.status(404).json({ error: '正则规则不存在' });
    return;
  }
  const b = req.body || {};
  const nextScope =
    b.scope === 'global' || b.scope === 'character' || b.scope === 'preset' || b.scope === 'orphaned'
      ? b.scope
      : existing.scope ?? 'global';
  const nextTarget =
    nextScope === 'global' || nextScope === 'orphaned' ? null : b.targetId !== undefined ? b.targetId : existing.target_id;
  const nextEnabled =
    nextScope === 'orphaned' ? 0 : b.enabled !== undefined ? (b.enabled ? 1 : 0) : existing.enabled;
  const nextLegacyInfo = nextScope === 'orphaned' ? existing.legacy_info ?? null : null;
  db.prepare(
    'UPDATE regex_rules SET name = ?, find_regex = ?, replace_string = ?, enabled = ?, placement = ?, markdown_only = ?, prompt_only = ?, scope = ?, target_id = ?, legacy_info = ? WHERE id = ?'
  ).run(
    b.name ?? existing.name,
    b.findRegex ?? existing.find_regex,
    b.replaceString ?? existing.replace_string,
    nextEnabled,
    b.placement ? JSON.stringify(b.placement) : existing.placement,
    b.markdownOnly !== undefined ? (b.markdownOnly ? 1 : 0) : existing.markdown_only,
    b.promptOnly !== undefined ? (b.promptOnly ? 1 : 0) : existing.prompt_only,
    nextScope,
    nextTarget,
    nextLegacyInfo,
    req.params.id
  );
  const row = db.prepare('SELECT * FROM regex_rules WHERE id = ?').get(req.params.id);
  res.json(mapRegexRow(row));
});

regexRouter.delete('/:id', (req, res) => {
  db.prepare('DELETE FROM regex_rules WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});
