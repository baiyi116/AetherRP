import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { db } from '../db/database.js';
import type { Persona } from '../types/models.js';

export const personasRouter = Router();

export function mapPersonaRow(row: any): Persona {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    isDefault: Boolean(row.is_default),
    linkedLorebookIds: JSON.parse(row.linked_lorebook_ids || '[]'),
    createdAt: row.created_at,
  };
}

personasRouter.get('/', (_req, res) => {
  const rows = db.prepare('SELECT * FROM personas ORDER BY is_default DESC, created_at ASC').all();
  res.json(rows.map(mapPersonaRow));
});

personasRouter.post('/', (req, res) => {
  const id = uuidv4();
  const now = new Date().toISOString();
  const { name, description, isDefault, linkedLorebookIds } = req.body || {};
  if (isDefault) {
    db.prepare('UPDATE personas SET is_default = 0').run();
  }
  db.prepare(
    'INSERT INTO personas (id, name, description, is_default, linked_lorebook_ids, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(
    id,
    name || '新用户人设',
    description || '',
    isDefault ? 1 : 0,
    JSON.stringify(Array.isArray(linkedLorebookIds) ? linkedLorebookIds : []),
    now
  );
  const row = db.prepare('SELECT * FROM personas WHERE id = ?').get(id);
  res.status(201).json(mapPersonaRow(row));
});

personasRouter.put('/:id', (req, res) => {
  const existing = db.prepare('SELECT * FROM personas WHERE id = ?').get(req.params.id) as any;
  if (!existing) {
    res.status(404).json({ error: '人设不存在' });
    return;
  }
  const { name, description, isDefault, linkedLorebookIds } = req.body || {};
  if (isDefault) {
    db.prepare('UPDATE personas SET is_default = 0').run();
  }
  db.prepare('UPDATE personas SET name = ?, description = ?, is_default = ?, linked_lorebook_ids = ? WHERE id = ?').run(
    name ?? existing.name,
    description ?? existing.description,
    isDefault !== undefined ? (isDefault ? 1 : 0) : existing.is_default,
    Array.isArray(linkedLorebookIds) ? JSON.stringify(linkedLorebookIds) : existing.linked_lorebook_ids,
    req.params.id
  );
  const row = db.prepare('SELECT * FROM personas WHERE id = ?').get(req.params.id);
  res.json(mapPersonaRow(row));
});

personasRouter.delete('/:id', (req, res) => {
  db.prepare('DELETE FROM personas WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});
