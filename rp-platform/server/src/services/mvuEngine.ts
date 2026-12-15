import { v4 as uuidv4 } from 'uuid';
import { db } from '../db/database.js';
import { logRuntime } from './runtimeLogger.js';
import type { Lorebook } from '../types/models.js';

/**
 * Lightweight YAML/JSON parser for ST MVU [InitVar] lorebook entries.
 * Supports JSON directly and common indented YAML (objects, arrays, strings, numbers, booleans).
 */
export function parseInitVarContent(raw: string): Record<string, any> {
  const cleaned = raw
    .replace(/```(?:yaml|yml|json)?/gi, '')
    .replace(/```/g, '')
    .trim();
  if (!cleaned) return {};

  // 1) Try JSON first
  if (cleaned.startsWith('{')) {
    try {
      const obj = JSON.parse(cleaned);
      if (obj && typeof obj === 'object') return obj;
    } catch {
      // fall through to YAML-lite
    }
  }

  // 2) Lightweight indentation-based YAML parser (handles nested maps + inline JSON arrays/values)
  const root: Record<string, any> = {};
  const stack: Array<{ indent: number; obj: Record<string, any> }> = [{ indent: -1, obj: root }];

  const parseScalar = (valStr: string): any => {
    const v = valStr.trim();
    if (!v) return '';
    if (v === 'true') return true;
    if (v === 'false') return false;
    if (v === 'null' || v === '~') return null;
    if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
    if ((v.startsWith('[') && v.endsWith(']')) || (v.startsWith('{') && v.endsWith('}'))) {
      try {
        return JSON.parse(v);
      } catch {
        return v;
      }
    }
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      return v.slice(1, -1);
    }
    return v;
  };

  for (const rawLine of cleaned.split(/\r?\n/)) {
    const noComment = rawLine.replace(/\s+#.*$/, '');
    if (!noComment.trim() || noComment.trim().startsWith('#')) continue;
    const indent = noComment.search(/\S/);
    const line = noComment.trim();
    const colonIdx = line.indexOf(':');
    if (colonIdx === -1) continue;

    const key = line.slice(0, colonIdx).trim().replace(/^["']|["']$/g, '');
    const rest = line.slice(colonIdx + 1).trim();

    while (stack.length > 1 && stack[stack.length - 1].indent >= indent) {
      stack.pop();
    }
    const parent = stack[stack.length - 1].obj;

    if (!rest) {
      const child: Record<string, any> = {};
      parent[key] = child;
      stack.push({ indent, obj: child });
    } else {
      parent[key] = parseScalar(rest);
    }
  }

  return root;
}

/**
 * Find and parse [InitVar] / [initvar] entry from linked lorebooks.
 */
export function extractInitialVariablesFromLorebooks(lorebooks: Lorebook[]): Record<string, any> {
  for (const lb of lorebooks) {
    const initEntry = lb.entries.find((e) => /\[initvar\]/i.test(e.title || '') && e.content?.trim());
    if (initEntry) {
      return parseInitVarContent(initEntry.content);
    }
  }
  return {};
}

function splitPath(pathStr: string): Array<string | number> {
  const parts: Array<string | number> = [];
  const re = /([^.\[\]]+)|\[(\d+)\]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(pathStr)) !== null) {
    if (m[1] !== undefined) parts.push(m[1].trim());
    else if (m[2] !== undefined) parts.push(Number(m[2]));
  }
  return parts;
}

function getByPath(obj: any, pathStr: string): any {
  let cur = obj;
  for (const key of splitPath(pathStr)) {
    if (cur == null) return undefined;
    cur = cur[key];
  }
  return cur;
}

function setByPath(obj: any, pathStr: string, val: any): void {
  const parts = splitPath(pathStr);
  if (parts.length === 0) return;
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    const k = parts[i];
    const nextK = parts[i + 1];
    if (cur[k] == null || typeof cur[k] !== 'object') {
      cur[k] = typeof nextK === 'number' ? [] : {};
    }
    cur = cur[k];
  }
  cur[parts[parts.length - 1]] = val;
}

function parseArgValue(raw: string): any {
  const s = raw.trim();
  if (!s) return '';
  if (s === 'true') return true;
  if (s === 'false') return false;
  if (s === 'null') return null;
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  if ((s.startsWith("'") && s.endsWith("'")) || (s.startsWith('"') && s.endsWith('"'))) {
    return s.slice(1, -1);
  }
  try {
    return JSON.parse(s);
  } catch {
    return s;
  }
}

function decodeJsonPointerToken(token: string): string {
  return token.replace(/~1/g, '/').replace(/~0/g, '~');
}

function parseJsonPointer(pointer: string): string[] {
  const s = String(pointer || '').trim();
  if (!s || s === '/') return [];
  const raw = s.startsWith('/') ? s.slice(1) : s;
  return raw.split('/').map(decodeJsonPointerToken);
}

/**
 * Strip JS-style line/block comments outside double-quoted JSON strings
 * (some LLMs emit // comments inside <json_patch> blocks).
 */
function stripJsonComments(input: string): string {
  let out = '';
  let inStr = false;
  let escape = false;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    const next = input[i + 1];
    if (inStr) {
      out += ch;
      if (escape) {
        escape = false;
      } else if (ch === '\\') {
        escape = true;
      } else if (ch === '"') {
        inStr = false;
      }
      continue;
    }
    if (ch === '"') {
      inStr = true;
      out += ch;
      continue;
    }
    if (ch === '/' && next === '/') {
      while (i < input.length && input[i] !== '\n') i++;
      out += '\n';
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < input.length && !(input[i] === '*' && input[i + 1] === '/')) i++;
      i++;
      continue;
    }
    out += ch;
  }
  return out;
}

function applyJsonPatchOp(root: Record<string, any>, opObj: any): boolean {
  if (!opObj || typeof opObj !== 'object') return false;
  const op = String(opObj.op || '').toLowerCase();
  const tokens = parseJsonPointer(opObj.path);
  if (tokens.length === 0) return false;

  // Traverse to parent container, creating intermediate objects/arrays if needed
  let cur: any = root;
  for (let i = 0; i < tokens.length - 1; i++) {
    const key = tokens[i];
    const nextKey = tokens[i + 1];
    if (Array.isArray(cur)) {
      const idx = Number(key);
      if (Number.isNaN(idx) || idx < 0) return false;
      if (cur[idx] == null || typeof cur[idx] !== 'object') {
        cur[idx] = /^\d+$/.test(nextKey) || nextKey === '-' ? [] : {};
      }
      cur = cur[idx];
    } else if (cur && typeof cur === 'object') {
      if (cur[key] == null || typeof cur[key] !== 'object') {
        cur[key] = /^\d+$/.test(nextKey) || nextKey === '-' ? [] : {};
      }
      cur = cur[key];
    } else {
      return false;
    }
  }

  const last = tokens[tokens.length - 1];
  if (op === 'replace' || op === 'add') {
    if (Array.isArray(cur)) {
      if (last === '-') {
        cur.push(opObj.value);
        return true;
      }
      const idx = Number(last);
      if (Number.isNaN(idx) || idx < 0) return false;
      if (op === 'add' && idx <= cur.length) {
        cur.splice(idx, 0, opObj.value);
      } else {
        cur[idx] = opObj.value;
      }
      return true;
    }
    if (cur && typeof cur === 'object') {
      cur[last] = opObj.value;
      return true;
    }
    return false;
  }

  if (op === 'remove') {
    if (Array.isArray(cur)) {
      const idx = Number(last);
      if (!Number.isNaN(idx) && idx >= 0 && idx < cur.length) {
        cur.splice(idx, 1);
        return true;
      }
      return false;
    }
    if (cur && typeof cur === 'object' && Object.prototype.hasOwnProperty.call(cur, last)) {
      delete cur[last];
      return true;
    }
    return false;
  }

  return false;
}

/**
 * Execute MVU <UpdateVariable> / <update> commands:
 * 1) Classic MVU lodash commands (_.set, _.add, _.assign, _.insert, _.remove)
 * 2) MVU Beta RFC 6902 <json_patch>[...]</json_patch> arrays
 * on a cloned stat_data object safely without eval().
 */
export function applyMvuUpdateBlock(currentStatData: Record<string, any>, messageText: string): {
  changed: boolean;
  nextStatData: Record<string, any>;
} {
  const blockMatch = messageText.match(/<update(?:variable)?>([\s\S]*?)<\/update(?:variable)?>/i);
  const directPatchMatch = !blockMatch ? messageText.match(/<json_patch>([\s\S]*?)<\/json_patch>/i) : null;
  if (!blockMatch && !directPatchMatch) return { changed: false, nextStatData: currentStatData };

  const rawBlock = blockMatch ? blockMatch[1] : messageText;
  const body = rawBlock.replace(/<analysis>[\s\S]*?<\/analysis>/gi, '');
  const next = JSON.parse(JSON.stringify(currentStatData || {}));
  let changed = false;

  // 1) Support MVU Beta RFC 6902 <json_patch>[...]</json_patch>
  const patchRe = /<json_patch>([\s\S]*?)<\/json_patch>/gi;
  let pm: RegExpExecArray | null;
  while ((pm = patchRe.exec(body)) !== null) {
    const cleaned = stripJsonComments(
      pm[1]
        .replace(/```(?:json)?/gi, '')
        .replace(/```/g, '')
        .trim()
    ).replace(/,\s*([}\]])/g, '$1'); // tolerate trailing commas from LLMs
    if (!cleaned) continue;
    try {
      const ops = JSON.parse(cleaned);
      if (Array.isArray(ops)) {
        let appliedCount = 0;
        for (const opObj of ops) {
          if (applyJsonPatchOp(next, opObj)) {
            changed = true;
            appliedCount++;
          }
        }
        if (appliedCount > 0) {
          logRuntime({
            category: 'mvu',
            title: 'MVU <json_patch> 变量更新成功',
            summary: `已应用 ${appliedCount}/${ops.length} 条补丁`,
            outputPreview: JSON.stringify(ops, null, 2),
          });
        }
      }
    } catch (err: any) {
      logRuntime({
        level: 'warn',
        category: 'mvu',
        title: 'MVU <json_patch> JSON 解析失败',
        summary: '模型输出的补丁格式不合法，已跳过',
        inputPreview: cleaned,
        errorDetail: err?.message || String(err),
      });
    }
  }

  // 2) Match classic _.op('path', arg2, ...)
  const cmdRe = /_\.(set|add|assign|insert|remove|delete)\s*\(\s*(['"])([^'"]+)\2(?:\s*,\s*([^;)\n]+))?(?:\s*,\s*([^;)\n]+))?\s*\)/gi;
  let m: RegExpExecArray | null;
  while ((m = cmdRe.exec(body)) !== null) {
    const op = m[1].toLowerCase();
    const pathStr = m[3];
    const arg1 = m[4] !== undefined ? parseArgValue(m[4]) : undefined;
    const arg2 = m[5] !== undefined ? parseArgValue(m[5]) : undefined;

    if (op === 'set') {
      // _.set('path', newVal) or _.set('path', oldVal, newVal)
      const val = arg2 !== undefined ? arg2 : arg1;
      setByPath(next, pathStr, val);
      changed = true;
    } else if (op === 'add') {
      const delta = Number(arg1);
      if (!Number.isNaN(delta)) {
        const cur = Number(getByPath(next, pathStr) ?? 0);
        setByPath(next, pathStr, cur + delta);
        changed = true;
      }
    } else if (op === 'assign' && arg1 && typeof arg1 === 'object') {
      const cur = getByPath(next, pathStr);
      setByPath(next, pathStr, { ...(cur && typeof cur === 'object' ? cur : {}), ...arg1 });
      changed = true;
    } else if (op === 'insert') {
      const cur = getByPath(next, pathStr);
      const arr = Array.isArray(cur) ? cur : [];
      if (arg1 !== undefined) arr.push(arg1);
      setByPath(next, pathStr, arr);
      changed = true;
    } else if (op === 'remove' || op === 'delete') {
      const parts = splitPath(pathStr);
      if (parts.length > 0) {
        const parent = parts.length === 1 ? next : getByPath(next, parts.slice(0, -1).join('.'));
        if (parent && typeof parent === 'object') {
          delete parent[parts[parts.length - 1]];
          changed = true;
        }
      }
    }
  }

  return { changed, nextStatData: next };
}

export function getLatestChatVariables(chatId: string): Record<string, any> {
  const row = db
    .prepare('SELECT stat_data FROM chat_variables WHERE chat_id = ? ORDER BY sort_order DESC, created_at DESC LIMIT 1')
    .get(chatId) as { stat_data: string } | undefined;
  return row ? JSON.parse(row.stat_data || '{}') : {};
}

export function saveChatVariablesSnapshot(
  chatId: string,
  messageId: string | null,
  sortOrder: number,
  statData: Record<string, any>
): void {
  if (messageId) {
    db.prepare('DELETE FROM chat_variables WHERE chat_id = ? AND message_id = ?').run(chatId, messageId);
  }
  db.prepare(
    'INSERT INTO chat_variables (id, chat_id, message_id, sort_order, stat_data, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(uuidv4(), chatId, messageId, sortOrder, JSON.stringify(statData), new Date().toISOString());
}

export function copyVariablesToBranch(
  parentChatId: string,
  newChatId: string,
  cutSortOrder: number,
  messageIdMap: Map<string, string>
): void {
  const rows = db
    .prepare('SELECT * FROM chat_variables WHERE chat_id = ? AND sort_order <= ? ORDER BY sort_order ASC')
    .all(parentChatId, cutSortOrder) as any[];
  for (const r of rows) {
    const mappedMsg = r.message_id ? messageIdMap.get(r.message_id) || null : null;
    db.prepare(
      'INSERT INTO chat_variables (id, chat_id, message_id, sort_order, stat_data, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(uuidv4(), newChatId, mappedMsg, r.sort_order, r.stat_data, r.created_at);
  }
}
