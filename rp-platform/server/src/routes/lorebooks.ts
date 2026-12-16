import { Router } from 'express';
import multer from 'multer';
import { v4 as uuidv4 } from 'uuid';
import { db, getModelRouterConfig } from '../db/database.js';
import { generateLorebookCatalog, parseSillyTavernLorebook } from '../services/lorebookEngine.js';
import { resolveEndpoint } from '../services/llmClient.js';
import { decodeUploadFilename } from '../services/filenameUtil.js';
import type { Lorebook } from '../types/models.js';

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });
export const lorebooksRouter = Router();

// One-time safe repair for any previously imported mojibake lorebook filenames
for (const r of db.prepare('SELECT id, name FROM lorebooks').all() as Array<{ id: string; name: string }>) {
  const fixed = decodeUploadFilename(r.name);
  if (fixed !== r.name) {
    db.prepare('UPDATE lorebooks SET name = ? WHERE id = ?').run(fixed, r.id);
  }
}

export function mapLorebookRow(row: any): Lorebook {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    enabledGlobal: Boolean(row.enabled_global),
    tags: JSON.parse(row.tags || '[]'),
    entries: JSON.parse(row.entries || '[]'),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

lorebooksRouter.get('/', (_req, res) => {
  const rows = db.prepare('SELECT * FROM lorebooks ORDER BY updated_at DESC').all();
  res.json(rows.map(mapLorebookRow));
});

lorebooksRouter.post('/import', upload.single('file'), (req, res) => {
  try {
    if (!req.file) {
      res.status(400).json({ error: '请上传世界书 JSON 文件' });
      return;
    }
    const raw = JSON.parse(req.file.buffer.toString('utf8'));
    const fallbackName = decodeUploadFilename(req.file.originalname).replace(/\.json$/i, '');
    const parsed = parseSillyTavernLorebook(raw, fallbackName);
    const id = uuidv4();
    const now = new Date().toISOString();

    db.prepare(
      'INSERT INTO lorebooks (id, name, description, enabled_global, entries, created_at, updated_at) VALUES (?, ?, ?, 0, ?, ?, ?)'
    ).run(id, parsed.name, parsed.description, JSON.stringify(parsed.entries), now, now);

    const row = db.prepare('SELECT * FROM lorebooks WHERE id = ?').get(id);
    res.status(201).json(mapLorebookRow(row));
  } catch (err: any) {
    res.status(400).json({ error: err?.message || '世界书导入失败' });
  }
});

lorebooksRouter.post('/', (req, res) => {
  const id = uuidv4();
  const now = new Date().toISOString();
  const b = req.body || {};
  db.prepare(
    'INSERT INTO lorebooks (id, name, description, enabled_global, tags, entries, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(
    id,
    b.name || '新世界书',
    b.description || '',
    b.enabledGlobal ? 1 : 0,
    JSON.stringify(Array.isArray(b.tags) ? b.tags : []),
    JSON.stringify(b.entries || []),
    now,
    now
  );
  const row = db.prepare('SELECT * FROM lorebooks WHERE id = ?').get(id);
  res.status(201).json(mapLorebookRow(row));
});

lorebooksRouter.put('/:id', (req, res) => {
  const existing = db.prepare('SELECT * FROM lorebooks WHERE id = ?').get(req.params.id) as any;
  if (!existing) {
    res.status(404).json({ error: '世界书不存在' });
    return;
  }
  const b = req.body || {};
  const now = new Date().toISOString();
  db.prepare(
    'UPDATE lorebooks SET name = ?, description = ?, enabled_global = ?, tags = ?, entries = ?, updated_at = ? WHERE id = ?'
  ).run(
    b.name ?? existing.name,
    b.description ?? existing.description,
    b.enabledGlobal !== undefined ? (b.enabledGlobal ? 1 : 0) : existing.enabled_global,
    Array.isArray(b.tags) ? JSON.stringify(b.tags) : existing.tags || '[]',
    b.entries ? JSON.stringify(b.entries) : existing.entries,
    now,
    req.params.id
  );
  const row = db.prepare('SELECT * FROM lorebooks WHERE id = ?').get(req.params.id);
  res.json(mapLorebookRow(row));
});

lorebooksRouter.post('/:id/generate-catalog', async (req, res) => {
  try {
    const existing = db.prepare('SELECT * FROM lorebooks WHERE id = ?').get(req.params.id);
    if (!existing) {
      res.status(404).json({ error: '世界书不存在' });
      return;
    }
    const lb = mapLorebookRow(existing);
    const routerCfg = getModelRouterConfig();
    const endpoint = resolveEndpoint(routerCfg, 'lorebookCatalog');
    const forceAll = Boolean(req.body?.forceAll);

    const { updatedEntries, generatedCount } = await generateLorebookCatalog(lb, endpoint, !forceAll);
    const now = new Date().toISOString();
    db.prepare('UPDATE lorebooks SET entries = ?, updated_at = ? WHERE id = ?').run(
      JSON.stringify(updatedEntries),
      now,
      lb.id
    );
    const updated = db.prepare('SELECT * FROM lorebooks WHERE id = ?').get(lb.id);
    res.json({ lorebook: mapLorebookRow(updated), generatedCount });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || '目录自动生成失败' });
  }
});

lorebooksRouter.get('/:id/linked-assets', (req, res) => {
  const lbId = req.params.id;
  const statusTemplates = db
    .prepare('SELECT id, name FROM status_templates WHERE linked_lorebook_id = ?')
    .all(lbId) as Array<{ id: string; name: string }>;
  const usedByCharacters: string[] = [];
  for (const r of db.prepare('SELECT name, linked_lorebook_id, linked_lorebook_ids FROM characters').all() as any[]) {
    const list: string[] = JSON.parse(r.linked_lorebook_ids || '[]');
    if (list.includes(lbId) || r.linked_lorebook_id === lbId) usedByCharacters.push(r.name);
  }
  const usedByPersonas: string[] = [];
  for (const r of db.prepare('SELECT name, linked_lorebook_ids FROM personas').all() as any[]) {
    if (JSON.parse(r.linked_lorebook_ids || '[]').includes(lbId)) usedByPersonas.push(r.name);
  }
  res.json({ statusTemplates, usedByCharacters, usedByPersonas });
});

lorebooksRouter.delete('/:id', (req, res) => {
  const lbId = req.params.id;
  const existing = db.prepare('SELECT name FROM lorebooks WHERE id = ?').get(lbId) as { name: string } | undefined;
  const legacyJson = JSON.stringify({
    sourceType: 'lorebook',
    sourceName: existing?.name || '已删除世界书',
    deletedAt: new Date().toISOString(),
  });
  const b = (req.body && typeof req.body === 'object' ? req.body : {}) as {
    selective?: boolean;
    deleteStatusTemplateIds?: string[];
  };

  if (b.selective) {
    const delTpl = new Set(b.deleteStatusTemplateIds || []);
    for (const t of db.prepare('SELECT id FROM status_templates WHERE linked_lorebook_id = ?').all(lbId) as any[]) {
      if (delTpl.has(t.id)) db.prepare('DELETE FROM status_templates WHERE id = ?').run(t.id);
      else
        db.prepare(
          "UPDATE status_templates SET scope = 'orphaned', target_id = NULL, linked_lorebook_id = NULL, enabled = 0, legacy_info = ? WHERE id = ?"
        ).run(legacyJson, t.id);
    }
  } else {
    db.prepare(
      "UPDATE status_templates SET scope = 'orphaned', target_id = NULL, linked_lorebook_id = NULL, enabled = 0, legacy_info = ? WHERE linked_lorebook_id = ?"
    ).run(legacyJson, lbId);
  }

  // Cleanly unbind this lorebook from all characters, personas & chats
  for (const r of db.prepare('SELECT id, linked_lorebook_id, linked_lorebook_ids FROM characters').all() as any[]) {
    const list: string[] = JSON.parse(r.linked_lorebook_ids || '[]');
    if (list.includes(lbId) || r.linked_lorebook_id === lbId) {
      const next = list.filter((x) => x !== lbId);
      db.prepare('UPDATE characters SET linked_lorebook_id = ?, linked_lorebook_ids = ? WHERE id = ?').run(
        next[0] || null,
        JSON.stringify(next),
        r.id
      );
    }
  }
  for (const r of db.prepare('SELECT id, linked_lorebook_ids FROM personas').all() as any[]) {
    const list: string[] = JSON.parse(r.linked_lorebook_ids || '[]');
    if (list.includes(lbId)) {
      db.prepare('UPDATE personas SET linked_lorebook_ids = ? WHERE id = ?').run(
        JSON.stringify(list.filter((x) => x !== lbId)),
        r.id
      );
    }
  }
  for (const r of db.prepare('SELECT id, active_lorebook_ids FROM chats').all() as any[]) {
    const list: string[] = JSON.parse(r.active_lorebook_ids || '[]');
    if (list.includes(lbId)) {
      db.prepare('UPDATE chats SET active_lorebook_ids = ? WHERE id = ?').run(
        JSON.stringify(list.filter((x) => x !== lbId)),
        r.id
      );
    }
  }

  db.prepare('DELETE FROM lorebooks WHERE id = ?').run(lbId);
  res.json({ ok: true });
});
