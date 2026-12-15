import { v4 as uuidv4 } from 'uuid';
import type { LorebookEntry } from '../types/models.js';

export interface ParsedCardResult {
  name: string;
  description: string;
  personality: string;
  scenario: string;
  firstMes: string;
  alternateGreetings: string[];
  mesExample: string;
  systemPrompt: string;
  postHistoryInstructions: string;
  creatorNotes: string;
  tags: string[];
  specVersion: string;
  rawCardJson: string;
  embeddedLorebook?: {
    name: string;
    description: string;
    entries: LorebookEntry[];
  };
}

/**
 * Extract `ccv3` (preferred) or `chara` base64 JSON payload from a SillyTavern PNG buffer.
 */
export function extractJsonFromPng(buffer: Buffer): Record<string, any> {
  // PNG signature: 89 50 4E 47 0D 0A 1A 0A
  if (buffer.length < 8 || buffer[0] !== 0x89 || buffer[1] !== 0x50 || buffer[2] !== 0x4e || buffer[3] !== 0x47) {
    throw new Error('无效的 PNG 文件格式');
  }

  let offset = 8;
  const textChunks: Record<string, string> = {};

  while (offset + 8 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString('ascii', offset + 4, offset + 8);
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;

    if (dataEnd > buffer.length) break;

    if (type === 'tEXt') {
      const chunkData = buffer.subarray(dataStart, dataEnd);
      const nullIdx = chunkData.indexOf(0);
      if (nullIdx !== -1) {
        const keyword = chunkData.toString('latin1', 0, nullIdx).toLowerCase();
        const text = chunkData.toString('latin1', nullIdx + 1);
        textChunks[keyword] = text;
      }
    } else if (type === 'IEND') {
      break;
    }

    offset = dataEnd + 4; // skip 4-byte CRC
  }

  const encoded = textChunks['ccv3'] || textChunks['chara'];
  if (!encoded) {
    throw new Error('该 PNG 图片中未找到 SillyTavern 角色卡元数据（chara / ccv3）');
  }

  const decoded = Buffer.from(encoded, 'base64').toString('utf8');
  return JSON.parse(decoded);
}

export function normalizeCharacterCardJson(raw: Record<string, any>): ParsedCardResult {
  // Supports V2/V3 ({ spec, data: { ... } }) and V1 flat format
  const data = raw.data && typeof raw.data === 'object' ? raw.data : raw;
  const specVersion = raw.spec === 'chara_card_v3' ? 'v3' : raw.spec === 'chara_card_v2' ? 'v2' : 'v1';

  const result: ParsedCardResult = {
    name: String(data.name || raw.name || '未命名角色'),
    description: String(data.description || raw.description || ''),
    personality: String(data.personality || raw.personality || ''),
    scenario: String(data.scenario || raw.scenario || ''),
    firstMes: String(data.first_mes || raw.first_mes || ''),
    alternateGreetings: Array.isArray(data.alternate_greetings)
      ? data.alternate_greetings.map((x: unknown) => String(x))
      : [],
    mesExample: String(data.mes_example || raw.mes_example || ''),
    systemPrompt: String(data.system_prompt || ''),
    postHistoryInstructions: String(data.post_history_instructions || ''),
    creatorNotes: String(data.creator_notes || ''),
    tags: Array.isArray(data.tags) ? data.tags.map((x: unknown) => String(x)) : [],
    specVersion,
    rawCardJson: JSON.stringify(raw),
  };

  // Extract embedded character_book if present
  const book = data.character_book;
  if (book && Array.isArray(book.entries) && book.entries.length > 0) {
    result.embeddedLorebook = {
      name: String(book.name || `${result.name} 的内置世界书`),
      description: String(book.description || ''),
      entries: book.entries.map((e: any, idx: number) => ({
        uid: String(e.id ?? e.uid ?? uuidv4()),
        title: String(e.comment || e.name || (Array.isArray(e.keys) ? e.keys.join(', ') : `条目 ${idx + 1}`)),
        keys: Array.isArray(e.keys) ? e.keys.map(String) : [],
        secondaryKeys: Array.isArray(e.secondary_keys) ? e.secondary_keys.map(String) : [],
        content: String(e.content || ''),
        enabled: e.enabled !== false,
        constant: Boolean(e.constant),
        selective: Boolean(e.selective),
        order: Number(e.insertion_order ?? e.order ?? 100),
        position: e.position === 'before_char' ? 'before_char' : 'after_char',
        depth: Number(e.extensions?.depth ?? 4),
        role: 'system',
        probability: Number(e.extensions?.probability ?? 100),
        excludeRecursion: Boolean(e.extensions?.exclude_recursion),
      })),
    };
  }

  return result;
}
