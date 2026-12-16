import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import { v4 as uuidv4 } from 'uuid';
import { AVATARS_DIR, db, getModelRouterConfig, getPhase2Config } from '../db/database.js';
import { extractJsonFromPng, normalizeCharacterCardJson } from '../services/pngCardParser.js';
import { buildSillyTavernV2Png } from '../services/pngCardExporter.js';
import { parseSillyTavernRegex } from '../services/regexEngine.js';
import { syncEmbeddedScriptsForCharacter } from '../services/scriptEngine.js';
import { completeAssistantTask, resolveEndpoint } from '../services/llmClient.js';
import type { CharacterCard, CharacterCardMeta } from '../types/models.js';

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } });
export const charactersRouter = Router();

export function mapCharacterRow(row: any): CharacterCard {
  const parsedIds: string[] = JSON.parse(row.linked_lorebook_ids || '[]');
  const mergedIds = Array.from(
    new Set([...(row.linked_lorebook_id ? [row.linked_lorebook_id] : []), ...parsedIds])
  );
  let cardMeta: CharacterCardMeta = {};
  try {
    const parsed = JSON.parse(row.card_meta || '{}');
    if (parsed && typeof parsed === 'object') cardMeta = parsed;
  } catch {
    cardMeta = {};
  }
  return {
    id: row.id,
    name: row.name,
    avatarPath: row.avatar_path,
    description: row.description,
    personality: row.personality,
    scenario: row.scenario,
    firstMes: row.first_mes,
    alternateGreetings: JSON.parse(row.alternate_greetings || '[]'),
    mesExample: row.mes_example,
    systemPrompt: row.system_prompt,
    postHistoryInstructions: row.post_history_instructions,
    creatorNotes: row.creator_notes,
    tags: JSON.parse(row.tags || '[]'),
    cardMeta,
    antiSlopWhitelist: JSON.parse(row.anti_slop_whitelist || '[]'),
    specVersion: row.spec_version,
    rawCardJson: row.raw_card_json,
    linkedLorebookId: row.linked_lorebook_id,
    linkedLorebookIds: mergedIds,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

charactersRouter.get('/', (_req, res) => {
  const rows = db.prepare('SELECT * FROM characters ORDER BY updated_at DESC').all();
  res.json(rows.map(mapCharacterRow));
});

charactersRouter.get('/:id', (req, res) => {
  const row = db.prepare('SELECT * FROM characters WHERE id = ?').get(req.params.id);
  if (!row) {
    res.status(404).json({ error: '角色卡不存在' });
    return;
  }
  res.json(mapCharacterRow(row));
});

/**
 * Auto-extract embedded `extensions.regex_scripts` from a SillyTavern character card JSON
 * and bind them to this character (scope = 'character').
 */
export function syncEmbeddedCardRegexes(characterId: string, rawCardJson: string | null): number {
  if (!rawCardJson) return 0;
  try {
    const raw = JSON.parse(rawCardJson);
    const data = raw.data && typeof raw.data === 'object' ? raw.data : raw;
    const ext = data.extensions || raw.extensions || {};
    if (!Array.isArray(ext.regex_scripts) || ext.regex_scripts.length === 0) return 0;

    const parsedList = parseSillyTavernRegex(ext.regex_scripts);
    const now = new Date().toISOString();
    // Replace previous auto-bound regexes for this character to avoid duplicates
    db.prepare("DELETE FROM regex_rules WHERE scope = 'character' AND target_id = ?").run(characterId);

    for (const r of parsedList) {
      db.prepare(
        "INSERT INTO regex_rules (id, name, find_regex, replace_string, enabled, placement, markdown_only, prompt_only, scope, target_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'character', ?, ?)"
      ).run(
        uuidv4(),
        r.name,
        r.findRegex,
        r.replaceString,
        r.enabled ? 1 : 0,
        JSON.stringify(r.placement),
        r.markdownOnly ? 1 : 0,
        r.promptOnly ? 1 : 0,
        characterId,
        now
      );
    }
    return parsedList.length;
  } catch {
    return 0;
  }
}

charactersRouter.post('/import', upload.single('file'), (req, res) => {
  try {
    if (!req.file) {
      res.status(400).json({ error: '请上传 PNG 或 JSON 格式的角色卡文件' });
      return;
    }

    const originalName = req.file.originalname.toLowerCase();
    let rawJson: Record<string, any>;
    let avatarPath: string | null = null;
    const id = uuidv4();

    if (originalName.endsWith('.png') || req.file.mimetype === 'image/png') {
      rawJson = extractJsonFromPng(req.file.buffer);
      const avatarFilename = `${id}.png`;
      fs.writeFileSync(path.join(AVATARS_DIR, avatarFilename), req.file.buffer);
      avatarPath = `/avatars/${avatarFilename}`;
    } else {
      rawJson = JSON.parse(req.file.buffer.toString('utf8'));
    }

    const parsed = normalizeCharacterCardJson(rawJson);
    const now = new Date().toISOString();
    let linkedLorebookId: string | null = null;

    if (parsed.embeddedLorebook && parsed.embeddedLorebook.entries.length > 0) {
      linkedLorebookId = uuidv4();
      db.prepare(
        'INSERT INTO lorebooks (id, name, description, enabled_global, entries, created_at, updated_at) VALUES (?, ?, ?, 0, ?, ?, ?)'
      ).run(
        linkedLorebookId,
        parsed.embeddedLorebook.name,
        parsed.embeddedLorebook.description,
        JSON.stringify(parsed.embeddedLorebook.entries),
        now,
        now
      );
    }

    db.prepare(
      `INSERT INTO characters (
        id, name, avatar_path, description, personality, scenario, first_mes,
        alternate_greetings, mes_example, system_prompt, post_history_instructions,
        creator_notes, tags, spec_version, raw_card_json, linked_lorebook_id, linked_lorebook_ids, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      parsed.name,
      avatarPath,
      parsed.description,
      parsed.personality,
      parsed.scenario,
      parsed.firstMes,
      JSON.stringify(parsed.alternateGreetings),
      parsed.mesExample,
      parsed.systemPrompt,
      parsed.postHistoryInstructions,
      parsed.creatorNotes,
      JSON.stringify(parsed.tags),
      parsed.specVersion,
      parsed.rawCardJson,
      linkedLorebookId,
      JSON.stringify(linkedLorebookId ? [linkedLorebookId] : []),
      now,
      now
    );

    // Auto-extract embedded card regex_scripts bound to this character
    syncEmbeddedCardRegexes(id, parsed.rawCardJson);
    if (getPhase2Config().scripts?.autoExtractOnImport !== false) {
      syncEmbeddedScriptsForCharacter(id, parsed.rawCardJson);
    }

    const row = db.prepare('SELECT * FROM characters WHERE id = ?').get(id);
    res.status(201).json(mapCharacterRow(row));
  } catch (err: any) {
    res.status(400).json({ error: err?.message || '角色卡导入失败' });
  }
});

charactersRouter.post('/', (req, res) => {
  const id = uuidv4();
  const now = new Date().toISOString();
  const b = req.body || {};
  const linkedIds: string[] = Array.isArray(b.linkedLorebookIds)
    ? b.linkedLorebookIds
    : b.linkedLorebookId
    ? [b.linkedLorebookId]
    : [];
  db.prepare(
    `INSERT INTO characters (
      id, name, avatar_path, description, personality, scenario, first_mes,
      alternate_greetings, mes_example, system_prompt, post_history_instructions,
      creator_notes, tags, anti_slop_whitelist, spec_version, raw_card_json, linked_lorebook_id, linked_lorebook_ids, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'v2', NULL, ?, ?, ?, ?)`
  ).run(
    id,
    b.name || '新角色',
    b.avatarPath || null,
    b.description || '',
    b.personality || '',
    b.scenario || '',
    b.firstMes || '',
    JSON.stringify(b.alternateGreetings || []),
    b.mesExample || '',
    b.systemPrompt || '',
    b.postHistoryInstructions || '',
    b.creatorNotes || '',
    JSON.stringify(b.tags || []),
    JSON.stringify(Array.isArray(b.antiSlopWhitelist) ? b.antiSlopWhitelist : []),
    linkedIds[0] || null,
    JSON.stringify(linkedIds),
    now,
    now
  );
  const row = db.prepare('SELECT * FROM characters WHERE id = ?').get(id);
  res.status(201).json(mapCharacterRow(row));
});

charactersRouter.put('/:id', (req, res) => {
  const existing = db.prepare('SELECT * FROM characters WHERE id = ?').get(req.params.id);
  if (!existing) {
    res.status(404).json({ error: '角色卡不存在' });
    return;
  }
  const b = req.body || {};
  const now = new Date().toISOString();
  const linkedIds: string[] = Array.isArray(b.linkedLorebookIds)
    ? b.linkedLorebookIds
    : b.linkedLorebookId !== undefined
    ? b.linkedLorebookId
      ? [b.linkedLorebookId]
      : []
    : JSON.parse((existing as any).linked_lorebook_ids || '[]');
  const primaryLinkedId = linkedIds[0] || null;

  db.prepare(
    `UPDATE characters SET
      name = ?, description = ?, personality = ?, scenario = ?, first_mes = ?,
      alternate_greetings = ?, mes_example = ?, system_prompt = ?,
      post_history_instructions = ?, creator_notes = ?, tags = ?, card_meta = ?, anti_slop_whitelist = ?,
      linked_lorebook_id = ?, linked_lorebook_ids = ?, updated_at = ?
    WHERE id = ?`
  ).run(
    b.name ?? (existing as any).name,
    b.description ?? (existing as any).description,
    b.personality ?? (existing as any).personality,
    b.scenario ?? (existing as any).scenario,
    b.firstMes ?? (existing as any).first_mes,
    JSON.stringify(b.alternateGreetings ?? JSON.parse((existing as any).alternate_greetings || '[]')),
    b.mesExample ?? (existing as any).mes_example,
    b.systemPrompt ?? (existing as any).system_prompt,
    b.postHistoryInstructions ?? (existing as any).post_history_instructions,
    b.creatorNotes ?? (existing as any).creator_notes,
    JSON.stringify(b.tags ?? JSON.parse((existing as any).tags || '[]')),
    JSON.stringify(b.cardMeta !== undefined ? b.cardMeta : JSON.parse((existing as any).card_meta || '{}')),
    JSON.stringify(b.antiSlopWhitelist ?? JSON.parse((existing as any).anti_slop_whitelist || '[]')),
    primaryLinkedId,
    JSON.stringify(linkedIds),
    now,
    req.params.id
  );
  const updated = db.prepare('SELECT * FROM characters WHERE id = ?').get(req.params.id);
  res.json(mapCharacterRow(updated));
});

charactersRouter.post('/:id/avatar', upload.single('file'), (req, res) => {
  const existing = db.prepare('SELECT * FROM characters WHERE id = ?').get(req.params.id) as any;
  if (!existing) {
    res.status(404).json({ error: '角色卡不存在' });
    return;
  }
  if (!req.file) {
    res.status(400).json({ error: '请上传图片文件' });
    return;
  }
  const ext = path.extname(req.file.originalname).toLowerCase() || '.png';
  const filename = `${req.params.id}_${Date.now()}${ext}`;
  fs.writeFileSync(path.join(AVATARS_DIR, filename), req.file.buffer);
  const avatarPath = `/avatars/${filename}`;
  const now = new Date().toISOString();
  db.prepare('UPDATE characters SET avatar_path = ?, updated_at = ? WHERE id = ?').run(avatarPath, now, req.params.id);
  const updated = db.prepare('SELECT * FROM characters WHERE id = ?').get(req.params.id);
  res.json(mapCharacterRow(updated));
});

charactersRouter.post('/:id/duplicate', (req, res) => {
  const existing = db.prepare('SELECT * FROM characters WHERE id = ?').get(req.params.id) as any;
  if (!existing) {
    res.status(404).json({ error: '角色卡不存在' });
    return;
  }
  const id = uuidv4();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO characters (
      id, name, avatar_path, description, personality, scenario, first_mes,
      alternate_greetings, mes_example, system_prompt, post_history_instructions,
      creator_notes, tags, spec_version, raw_card_json, linked_lorebook_id, linked_lorebook_ids, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    `${existing.name} (副本)`,
    existing.avatar_path,
    existing.description,
    existing.personality,
    existing.scenario,
    existing.first_mes,
    existing.alternate_greetings,
    existing.mes_example,
    existing.system_prompt,
    existing.post_history_instructions,
    existing.creator_notes,
    existing.tags,
    existing.spec_version,
    existing.raw_card_json,
    existing.linked_lorebook_id,
    existing.linked_lorebook_ids || '[]',
    now,
    now
  );
  const row = db.prepare('SELECT * FROM characters WHERE id = ?').get(id);
  res.status(201).json(mapCharacterRow(row));
});

charactersRouter.post('/batch-tags', (req, res) => {
  const { characterIds, addTags, removeTags } = req.body || {};
  if (!Array.isArray(characterIds) || characterIds.length === 0) {
    res.status(400).json({ error: '请先选择至少一张角色卡' });
    return;
  }
  const toAdd = Array.isArray(addTags) ? addTags.map((t: unknown) => String(t).trim()).filter(Boolean) : [];
  const toRemove = new Set(
    Array.isArray(removeTags) ? removeTags.map((t: unknown) => String(t).trim()).filter(Boolean) : []
  );
  const now = new Date().toISOString();

  let updatedCount = 0;
  for (const id of characterIds) {
    const row = db.prepare('SELECT tags FROM characters WHERE id = ?').get(id) as { tags: string } | undefined;
    if (!row) continue;
    const current: string[] = JSON.parse(row.tags || '[]');
    const merged = Array.from(new Set([...current, ...toAdd])).filter((t) => !toRemove.has(t));
    db.prepare('UPDATE characters SET tags = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(merged), now, id);
    updatedCount++;
  }
  res.json({ ok: true, updatedCount });
});

// Export standard SillyTavern V2 PNG character card (with chara tEXt chunk)
charactersRouter.get('/:id/export-png', (req, res) => {
  const row = db.prepare('SELECT * FROM characters WHERE id = ?').get(req.params.id);
  if (!row) {
    res.status(404).json({ error: '角色卡不存在' });
    return;
  }
  const card = mapCharacterRow(row);
  const pngBuf = buildSillyTavernV2Png(card);
  const safeName = encodeURIComponent(`${card.name}.png`);
  res.setHeader('Content-Type', 'image/png');
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${safeName}`);
  res.send(pngBuf);
});

// Re-extract embedded regex_scripts for already-imported character cards
charactersRouter.post('/:id/sync-embedded', (req, res) => {
  const row = db.prepare('SELECT * FROM characters WHERE id = ?').get(req.params.id) as any;
  if (!row) {
    res.status(404).json({ error: '角色卡不存在' });
    return;
  }
  const importedRegexCount = syncEmbeddedCardRegexes(row.id, row.raw_card_json);
  const scriptRes = syncEmbeddedScriptsForCharacter(row.id, row.raw_card_json);
  res.json({ ok: true, importedRegexCount, importedScriptCount: scriptRes.added + scriptRes.updated });
});

// Helper: unbind a lorebook ID from all characters, personas & chats when deleted
function unbindLorebookGlobally(lbId: string) {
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
  db.prepare('UPDATE status_templates SET linked_lorebook_id = NULL WHERE linked_lorebook_id = ?').run(lbId);
}

// Inspect all assets bound to a character before deletion or card update
charactersRouter.get('/:id/linked-assets', (req, res) => {
  const row = db.prepare('SELECT * FROM characters WHERE id = ?').get(req.params.id) as any;
  if (!row) {
    res.status(404).json({ error: '角色卡不存在' });
    return;
  }
  const card = mapCharacterRow(row);
  const allOtherChars = db.prepare('SELECT id, linked_lorebook_ids FROM characters WHERE id != ?').all(row.id) as any[];
  const allPersonas = db.prepare('SELECT id, linked_lorebook_ids FROM personas').all() as any[];

  const lorebooks = (card.linkedLorebookIds || [])
    .map((lbId) => {
      const lb = db.prepare('SELECT id, name, entries FROM lorebooks WHERE id = ?').get(lbId) as any;
      if (!lb) return null;
      let sharedCount = 0;
      for (const oc of allOtherChars) {
        if (JSON.parse(oc.linked_lorebook_ids || '[]').includes(lbId)) sharedCount++;
      }
      for (const pe of allPersonas) {
        if (JSON.parse(pe.linked_lorebook_ids || '[]').includes(lbId)) sharedCount++;
      }
      return {
        id: lb.id,
        name: lb.name,
        entryCount: JSON.parse(lb.entries || '[]').length,
        sharedWithOtherCount: sharedCount,
      };
    })
    .filter(Boolean);

  const regexRules = db
    .prepare("SELECT id, name FROM regex_rules WHERE scope = 'character' AND target_id = ?")
    .all(row.id) as Array<{ id: string; name: string }>;
  const scripts = db
    .prepare("SELECT id, name FROM scripts WHERE scope = 'character' AND target_id = ?")
    .all(row.id) as Array<{ id: string; name: string }>;
  const statusTemplates = db
    .prepare("SELECT id, name FROM status_templates WHERE scope = 'character' AND target_id = ?")
    .all(row.id) as Array<{ id: string; name: string }>;
  const plugins = db
    .prepare("SELECT id, name, icon FROM plugins WHERE scope = 'character' AND target_id = ?")
    .all(row.id) as Array<{ id: string; name: string; icon: string }>;
  const chatCount = ((db.prepare('SELECT COUNT(*) as c FROM chats WHERE character_id = ?').get(row.id) as any)?.c) || 0;

  res.json({ lorebooks, regexRules, scripts, statusTemplates, plugins, chatCount });
});

// Update an existing character card in-place (preserving character.id & all chats!)
charactersRouter.post('/:id/update-card', upload.single('file'), (req, res) => {
  try {
    const existing = db.prepare('SELECT * FROM characters WHERE id = ?').get(req.params.id) as any;
    if (!existing) {
      res.status(404).json({ error: '角色卡不存在' });
      return;
    }
    if (!req.file) {
      res.status(400).json({ error: '请上传新版 PNG 或 JSON 格式的角色卡文件' });
      return;
    }

    const originalName = req.file.originalname.toLowerCase();
    let rawJson: Record<string, any>;
    let nextAvatarPath: string | null = existing.avatar_path || null;
    const updateAvatar = req.body?.updateAvatar !== '0';

    if (originalName.endsWith('.png') || req.file.mimetype === 'image/png') {
      rawJson = extractJsonFromPng(req.file.buffer);
      if (updateAvatar) {
        const avatarFilename = `${existing.id}.png`;
        fs.writeFileSync(path.join(AVATARS_DIR, avatarFilename), req.file.buffer);
        nextAvatarPath = `/avatars/${avatarFilename}?v=${Date.now()}`;
      }
    } else {
      rawJson = JSON.parse(req.file.buffer.toString('utf8'));
    }

    const parsed = normalizeCharacterCardJson(rawJson);
    const now = new Date().toISOString();
    const strategy = String(req.body?.lorebookStrategy || 'replace'); // 'replace' | 'keep' | 'append'
    const syncRegex = req.body?.syncRegex !== '0';
    const syncScripts = req.body?.syncScripts !== '0';
    let deleteOldLorebookIds: string[] = [];
    try {
      deleteOldLorebookIds = JSON.parse(req.body?.deleteOldLorebookIds || '[]');
    } catch {
      deleteOldLorebookIds = [];
    }

    const existingCard = mapCharacterRow(existing);
    let nextLinkedIds: string[] = [...(existingCard.linkedLorebookIds || [])];
    let newLorebook: { id: string; name: string; entryCount: number } | null = null;

    if (
      (strategy === 'replace' || strategy === 'append') &&
      parsed.embeddedLorebook &&
      parsed.embeddedLorebook.entries.length > 0
    ) {
      const newLbId = uuidv4();
      db.prepare(
        'INSERT INTO lorebooks (id, name, description, enabled_global, entries, created_at, updated_at) VALUES (?, ?, ?, 0, ?, ?, ?)'
      ).run(
        newLbId,
        parsed.embeddedLorebook.name,
        parsed.embeddedLorebook.description,
        JSON.stringify(parsed.embeddedLorebook.entries),
        now,
        now
      );
      newLorebook = {
        id: newLbId,
        name: parsed.embeddedLorebook.name,
        entryCount: parsed.embeddedLorebook.entries.length,
      };
      if (strategy === 'replace') {
        nextLinkedIds = [newLbId];
      } else {
        nextLinkedIds = Array.from(new Set([...nextLinkedIds, newLbId]));
      }
    }

    // Delete any old lorebooks the user explicitly checked for removal
    let deletedOldLorebookCount = 0;
    for (const oldLbId of deleteOldLorebookIds) {
      if (oldLbId && oldLbId !== newLorebook?.id) {
        unbindLorebookGlobally(oldLbId);
        const r = db.prepare('DELETE FROM lorebooks WHERE id = ?').run(oldLbId);
        if (r.changes > 0) deletedOldLorebookCount++;
        nextLinkedIds = nextLinkedIds.filter((x) => x !== oldLbId);
      }
    }

    // Preserve user's custom tags by merging with new card tags
    const mergedTags = Array.from(new Set([...(existingCard.tags || []), ...(parsed.tags || [])]));

    db.prepare(
      `UPDATE characters SET
        name = ?, avatar_path = ?, description = ?, personality = ?, scenario = ?, first_mes = ?,
        alternate_greetings = ?, mes_example = ?, system_prompt = ?, post_history_instructions = ?,
        creator_notes = ?, tags = ?, spec_version = ?, raw_card_json = ?,
        linked_lorebook_id = ?, linked_lorebook_ids = ?, updated_at = ?
      WHERE id = ?`
    ).run(
      parsed.name,
      nextAvatarPath,
      parsed.description,
      parsed.personality,
      parsed.scenario,
      parsed.firstMes,
      JSON.stringify(parsed.alternateGreetings),
      parsed.mesExample,
      parsed.systemPrompt,
      parsed.postHistoryInstructions,
      parsed.creatorNotes,
      JSON.stringify(mergedTags),
      parsed.specVersion,
      parsed.rawCardJson,
      nextLinkedIds[0] || null,
      JSON.stringify(nextLinkedIds),
      now,
      existing.id
    );

    const importedRegexCount = syncRegex ? syncEmbeddedCardRegexes(existing.id, parsed.rawCardJson) : 0;
    const scriptRes = syncScripts
      ? syncEmbeddedScriptsForCharacter(existing.id, parsed.rawCardJson)
      : { added: 0, updated: 0 };

    const updatedRow = db.prepare('SELECT * FROM characters WHERE id = ?').get(existing.id);
    res.json({
      character: mapCharacterRow(updatedRow),
      newLorebook,
      importedRegexCount,
      importedScriptCount: scriptRes.added + scriptRes.updated,
      deletedOldLorebookCount,
    });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || '角色卡更新失败' });
  }
});

charactersRouter.delete('/:id', (req, res) => {
  const charId = req.params.id;
  const existing = db.prepare('SELECT name FROM characters WHERE id = ?').get(charId) as { name: string } | undefined;
  const legacyJson = JSON.stringify({
    sourceType: 'character',
    sourceName: existing?.name || '已删除角色卡',
    deletedAt: new Date().toISOString(),
  });
  const b = (req.body && typeof req.body === 'object' ? req.body : {}) as {
    selective?: boolean;
    deleteLorebookIds?: string[];
    deleteRegexIds?: string[];
    deleteScriptIds?: string[];
    deleteStatusTemplateIds?: string[];
    deletePluginIds?: string[];
  };

  if (b.selective) {
    // 1. Delete only checked lorebooks
    for (const lbId of b.deleteLorebookIds || []) {
      unbindLorebookGlobally(lbId);
      db.prepare('DELETE FROM lorebooks WHERE id = ?').run(lbId);
    }
    // 2. Delete checked scoped assets; mark unchecked ones as 'orphaned' (disabled + legacy_info recorded)
    const delRegex = new Set(b.deleteRegexIds || []);
    for (const r of db.prepare("SELECT id FROM regex_rules WHERE scope = 'character' AND target_id = ?").all(charId) as any[]) {
      if (delRegex.has(r.id)) db.prepare('DELETE FROM regex_rules WHERE id = ?').run(r.id);
      else
        db.prepare("UPDATE regex_rules SET scope = 'orphaned', target_id = NULL, enabled = 0, legacy_info = ? WHERE id = ?").run(
          legacyJson,
          r.id
        );
    }
    const delScripts = new Set(b.deleteScriptIds || []);
    for (const s of db.prepare("SELECT id FROM scripts WHERE scope = 'character' AND target_id = ?").all(charId) as any[]) {
      if (delScripts.has(s.id)) db.prepare('DELETE FROM scripts WHERE id = ?').run(s.id);
      else
        db.prepare("UPDATE scripts SET scope = 'orphaned', target_id = NULL, enabled = 0, legacy_info = ? WHERE id = ?").run(
          legacyJson,
          s.id
        );
    }
    const delTpl = new Set(b.deleteStatusTemplateIds || []);
    for (const t of db.prepare("SELECT id FROM status_templates WHERE scope = 'character' AND target_id = ?").all(charId) as any[]) {
      if (delTpl.has(t.id)) db.prepare('DELETE FROM status_templates WHERE id = ?').run(t.id);
      else
        db.prepare("UPDATE status_templates SET scope = 'orphaned', target_id = NULL, enabled = 0, legacy_info = ? WHERE id = ?").run(
          legacyJson,
          t.id
        );
    }
    const delPl = new Set(b.deletePluginIds || []);
    for (const p of db.prepare("SELECT id FROM plugins WHERE scope = 'character' AND target_id = ?").all(charId) as any[]) {
      if (delPl.has(p.id)) db.prepare('DELETE FROM plugins WHERE id = ?').run(p.id);
      else
        db.prepare("UPDATE plugins SET scope = 'orphaned', target_id = NULL, enabled = 0, legacy_info = ? WHERE id = ?").run(
          legacyJson,
          p.id
        );
    }
  } else {
    db.prepare("DELETE FROM scripts WHERE scope = 'character' AND target_id = ?").run(charId);
    db.prepare("DELETE FROM regex_rules WHERE scope = 'character' AND target_id = ?").run(charId);
    db.prepare("DELETE FROM status_templates WHERE scope = 'character' AND target_id = ?").run(charId);
    db.prepare("DELETE FROM plugins WHERE scope = 'character' AND target_id = ?").run(charId);
  }

  db.prepare('DELETE FROM characters WHERE id = ?').run(charId);
  res.json({ ok: true });
});

// On-demand AI tag suggestion via assistant model (user-triggered only)
charactersRouter.post('/:id/suggest-tags', async (req, res) => {
  try {
    const row = db.prepare('SELECT * FROM characters WHERE id = ?').get(req.params.id) as any;
    if (!row) {
      res.status(404).json({ error: '角色卡不存在' });
      return;
    }
    const card = mapCharacterRow(row);
    const allRows = db.prepare('SELECT tags FROM characters').all() as Array<{ tags: string }>;
    const tagCounts = new Map<string, number>();
    for (const r of allRows) {
      try {
        for (const t of JSON.parse(r.tags || '[]')) {
          const clean = String(t).trim();
          if (clean && clean !== '收藏') tagCounts.set(clean, (tagCounts.get(clean) || 0) + 1);
        }
      } catch {
        // ignore
      }
    }
    const existingLibraryTags = Array.from(tagCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 80)
      .map(([t]) => t);

    const routerCfg = getModelRouterConfig();
    const endpoint = resolveEndpoint(routerCfg, 'assistant');
    const summaryText = [
      `角色名：${card.name}`,
      card.description ? `角色设定：${card.description.slice(0, 1800)}` : '',
      card.personality ? `性格：${card.personality.slice(0, 400)}` : '',
      card.scenario ? `背景/场景：${card.scenario.slice(0, 600)}` : '',
      card.firstMes ? `开场白摘录：${card.firstMes.slice(0, 600)}` : '',
      card.tags.length > 0 ? `当前已有标签：${card.tags.join(', ')}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    const rawReply = await completeAssistantTask({
      endpoint,
      systemPrompt: `你是角色卡标签整理助手。请根据角色卡设定，为其推荐 3~6 个精炼、高辨识度的中文分类标签（涵盖世界观/题材、角色核心特质、玩法类型）。
要求：
1. 优先复用用户标签库里已有的近义标签，避免同义词分裂（例如库里已有「奇幻」就不要再造「西幻」「Fantasy」）。
2. 禁止推荐「收藏」及无意义的平台水词（如 OC、角色卡、RP、V3、女性/男性等过于宽泛的词）。
3. 只输出严格 JSON 数组，不要 Markdown 代码块或多余解释，格式：
[{"tag":"标签名","isExisting":true,"reason":"一句话理由"}]`,
      userPrompt: `用户标签库中已有标签（按频次排序）：\n${existingLibraryTags.length > 0 ? existingLibraryTags.join('、') : '（暂无已有标签）'}\n\n---\n待分析角色卡：\n${summaryText}`,
      maxTokens: 1024,
      temperature: 0.3,
    });

    const jsonMatch = rawReply.match(/\[[\s\S]*\]/);
    if (!jsonMatch) {
      res.status(502).json({ error: '副手模型未返回有效的标签 JSON 列表' });
      return;
    }
    const parsed = JSON.parse(jsonMatch[0]);
    const existingSet = new Set(existingLibraryTags);
    const currentSet = new Set(card.tags);
    const suggestions = (Array.isArray(parsed) ? parsed : [])
      .map((item: any) => {
        const tag = String(item?.tag || '').replace(/^#/, '').trim();
        return {
          tag,
          isExisting: existingSet.has(tag) || Boolean(item?.isExisting),
          alreadyOnCard: currentSet.has(tag),
          reason: String(item?.reason || '').trim(),
        };
      })
      .filter((x) => x.tag && x.tag !== '收藏')
      .slice(0, 8);

    res.json({ suggestions });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'AI 标签分析失败' });
  }
});
