import { Router } from 'express';
import multer from 'multer';
import { v4 as uuidv4 } from 'uuid';
import { db } from '../db/database.js';
import { seedBuiltinPlugins } from '../services/builtinPlugins.js';
import type { PluginItem, PluginPermission, PluginSlot } from '../types/models.js';

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });
export const pluginsRouter = Router();

// Ensure built-in starter plugins exist on startup
seedBuiltinPlugins();

function safeJson<T>(raw: any, fallback: T): T {
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function mapPluginRow(row: any): PluginItem {
  return {
    id: row.id,
    manifestId: row.manifest_id,
    name: row.name,
    version: row.version || '1.0.0',
    author: row.author || 'Community',
    description: row.description || '',
    icon: row.icon || '🧩',
    enabled: Boolean(row.enabled),
    slot: (row.slot || 'floating_widget') as PluginSlot,
    scope:
      row.scope === 'character' || row.scope === 'preset' || row.scope === 'orphaned' ? row.scope : 'global',
    targetId: row.target_id || null,
    legacyInfo: row.legacy_info ? JSON.parse(row.legacy_info) : null,
    permissions: safeJson<PluginPermission[]>(row.permissions, []),
    htmlContent: row.html_content || '',
    storageData: safeJson<Record<string, any>>(row.storage_data, {}),
    isBuiltin: Boolean(row.is_builtin),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function normalizeSlot(raw: any): PluginSlot {
  if (raw === 'side_tab' || raw === 'toolbar_button' || raw === 'floating_widget') return raw;
  return 'floating_widget';
}

const VALID_PERMISSIONS: Set<string> = new Set([
  'read_chat',
  'set_input',
  'send_message',
  'read_variables',
  'storage',
]);

function normalizePermissions(raw: any): PluginPermission[] {
  if (!Array.isArray(raw)) return ['read_chat', 'storage'];
  return raw.filter((p): p is PluginPermission => typeof p === 'string' && VALID_PERMISSIONS.has(p));
}

// List all plugins
pluginsRouter.get('/', (_req, res) => {
  const rows = db.prepare('SELECT * FROM plugins ORDER BY is_builtin DESC, updated_at DESC').all();
  res.json(rows.map(mapPluginRow));
});

// Create a custom plugin
pluginsRouter.post('/', (req, res) => {
  const b = req.body || {};
  const id = uuidv4();
  const now = new Date().toISOString();
  const manifestId =
    String(b.manifestId || '')
      .trim()
      .replace(/[^a-zA-Z0-9._-]/g, '-') || `custom-${id.slice(0, 8)}`;

  const scope = b.scope === 'character' || b.scope === 'preset' ? b.scope : 'global';
  const targetId = scope === 'global' ? null : b.targetId || null;

  try {
    db.prepare(
      `INSERT INTO plugins (
        id, manifest_id, name, version, author, description, icon, enabled, slot, scope, target_id,
        permissions, html_content, storage_data, is_builtin, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '{}', 0, ?, ?)`
    ).run(
      id,
      manifestId,
      String(b.name || '新扩展插件').trim() || '新扩展插件',
      String(b.version || '1.0.0'),
      String(b.author || 'User'),
      String(b.description || ''),
      String(b.icon || '🧩').slice(0, 4),
      b.enabled === false ? 0 : 1,
      normalizeSlot(b.slot),
      scope,
      targetId,
      JSON.stringify(normalizePermissions(b.permissions)),
      String(b.htmlContent || ''),
      now,
      now
    );

    const row = db.prepare('SELECT * FROM plugins WHERE id = ?').get(id);
    res.status(201).json(mapPluginRow(row));
  } catch (err: any) {
    res.status(400).json({ error: err?.message || '插件创建失败（可能 manifestId 重复）' });
  }
});

// Import an AetherRP plugin package (.json with { manifest, html } or flat fields)
pluginsRouter.post('/import', upload.single('file'), (req, res) => {
  try {
    let raw: any;
    if (req.file) {
      raw = JSON.parse(req.file.buffer.toString('utf8'));
    } else if (req.body && Object.keys(req.body).length > 0) {
      raw = req.body;
    } else {
      res.status(400).json({ error: '请上传插件包 JSON 文件' });
      return;
    }

    const manifest = raw.manifest && typeof raw.manifest === 'object' ? raw.manifest : raw;
    const htmlContent = String(raw.htmlContent ?? raw.html ?? manifest.htmlContent ?? '');
    if (!manifest.name && !htmlContent) {
      res.status(400).json({ error: '无效的 AetherRP 插件包格式' });
      return;
    }

    const manifestId =
      String(manifest.id || manifest.manifestId || `imported-${uuidv4().slice(0, 8)}`)
        .trim()
        .replace(/[^a-zA-Z0-9._-]/g, '-');

    const now = new Date().toISOString();
    const existing = db.prepare('SELECT id FROM plugins WHERE manifest_id = ?').get(manifestId) as
      | { id: string }
      | undefined;

    if (existing) {
      db.prepare(
        `UPDATE plugins SET
          name = ?, version = ?, author = ?, description = ?, icon = ?,
          slot = ?, permissions = ?, html_content = ?, updated_at = ?
         WHERE id = ?`
      ).run(
        String(manifest.name || '已导入插件'),
        String(manifest.version || '1.0.0'),
        String(manifest.author || 'Community'),
        String(manifest.description || ''),
        String(manifest.icon || '🧩').slice(0, 4),
        normalizeSlot(manifest.slot),
        JSON.stringify(normalizePermissions(manifest.permissions)),
        htmlContent,
        now,
        existing.id
      );
      const row = db.prepare('SELECT * FROM plugins WHERE id = ?').get(existing.id);
      res.json({ updated: true, plugin: mapPluginRow(row) });
      return;
    }

    const id = uuidv4();
    db.prepare(
      `INSERT INTO plugins (
        id, manifest_id, name, version, author, description, icon, enabled, slot,
        permissions, html_content, storage_data, is_builtin, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, '{}', 0, ?, ?)`
    ).run(
      id,
      manifestId,
      String(manifest.name || '已导入插件'),
      String(manifest.version || '1.0.0'),
      String(manifest.author || 'Community'),
      String(manifest.description || ''),
      String(manifest.icon || '🧩').slice(0, 4),
      normalizeSlot(manifest.slot),
      JSON.stringify(normalizePermissions(manifest.permissions)),
      htmlContent,
      now,
      now
    );

    const row = db.prepare('SELECT * FROM plugins WHERE id = ?').get(id);
    res.status(201).json({ updated: false, plugin: mapPluginRow(row) });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || '插件导入失败' });
  }
});

// Update plugin metadata/code/enabled
pluginsRouter.put('/:id', (req, res) => {
  const existing = db.prepare('SELECT * FROM plugins WHERE id = ?').get(req.params.id) as any;
  if (!existing) {
    res.status(404).json({ error: '插件不存在' });
    return;
  }

  const b = req.body || {};
  const now = new Date().toISOString();
  const nextScope =
    b.scope === 'global' || b.scope === 'character' || b.scope === 'preset' || b.scope === 'orphaned'
      ? b.scope
      : existing.scope || 'global';
  const nextTargetId =
    nextScope === 'global' || nextScope === 'orphaned'
      ? null
      : b.targetId !== undefined
        ? b.targetId
        : existing.target_id || null;
  const nextEnabled =
    nextScope === 'orphaned' ? 0 : b.enabled !== undefined ? (b.enabled ? 1 : 0) : existing.enabled;
  const nextLegacyInfo = nextScope === 'orphaned' ? existing.legacy_info ?? null : null;

  db.prepare(
    `UPDATE plugins SET
      name = ?, version = ?, author = ?, description = ?, icon = ?,
      enabled = ?, slot = ?, scope = ?, target_id = ?, legacy_info = ?, permissions = ?, html_content = ?, updated_at = ?
     WHERE id = ?`
  ).run(
    b.name !== undefined ? String(b.name) : existing.name,
    b.version !== undefined ? String(b.version) : existing.version,
    b.author !== undefined ? String(b.author) : existing.author,
    b.description !== undefined ? String(b.description) : existing.description,
    b.icon !== undefined ? String(b.icon).slice(0, 4) : existing.icon,
    nextEnabled,
    b.slot !== undefined ? normalizeSlot(b.slot) : existing.slot,
    nextScope,
    nextTargetId,
    nextLegacyInfo,
    b.permissions !== undefined ? JSON.stringify(normalizePermissions(b.permissions)) : existing.permissions,
    b.htmlContent !== undefined ? String(b.htmlContent) : existing.html_content,
    now,
    req.params.id
  );

  const row = db.prepare('SELECT * FROM plugins WHERE id = ?').get(req.params.id);
  res.json(mapPluginRow(row));
});

// Persist plugin key-value storage (called by AetherSDK.storage.set)
pluginsRouter.put('/:id/storage', (req, res) => {
  const existing = db.prepare('SELECT id, storage_data FROM plugins WHERE id = ?').get(req.params.id) as any;
  if (!existing) {
    res.status(404).json({ error: '插件不存在' });
    return;
  }

  const current = safeJson<Record<string, any>>(existing.storage_data, {});
  const { key, value, replaceAll } = req.body || {};
  let next: Record<string, any>;
  if (replaceAll && typeof replaceAll === 'object') {
    next = replaceAll;
  } else if (typeof key === 'string') {
    next = { ...current, [key]: value };
  } else {
    res.status(400).json({ error: '缺少存储键 key' });
    return;
  }

  const now = new Date().toISOString();
  db.prepare('UPDATE plugins SET storage_data = ?, updated_at = ? WHERE id = ?').run(
    JSON.stringify(next),
    now,
    req.params.id
  );
  res.json({ ok: true, storageData: next });
});

// Export plugin package as standard AetherRP Plugin JSON
pluginsRouter.get('/:id/export', (req, res) => {
  const row = db.prepare('SELECT * FROM plugins WHERE id = ?').get(req.params.id) as any;
  if (!row) {
    res.status(404).json({ error: '插件不存在' });
    return;
  }
  const p = mapPluginRow(row);
  const pkg = {
    schema: 'aetherrp-plugin-v1',
    manifest: {
      id: p.manifestId,
      name: p.name,
      version: p.version,
      author: p.author,
      description: p.description,
      icon: p.icon,
      slot: p.slot,
      permissions: p.permissions,
    },
    html: p.htmlContent,
  };
  const safeName = p.name.replace(/[\\/:*?"<>|]/g, '_');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(safeName + '.aether-plugin.json')}`);
  res.send(JSON.stringify(pkg, null, 2));
});

// Delete a plugin
pluginsRouter.delete('/:id', (req, res) => {
  db.prepare('DELETE FROM plugins WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});
