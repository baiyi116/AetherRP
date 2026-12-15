import fs from 'node:fs';
import path from 'node:path';
import { AVATARS_DIR } from '../db/database.js';
import type { CharacterCard } from '../types/models.js';

// Minimal valid 1x1 dark indigo PNG fallback when character has no avatar image
const FALLBACK_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

// Standard PNG CRC32 table
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type: string, data: Buffer): Buffer {
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

/**
 * Pack a CharacterCard into a standard SillyTavern V2 PNG buffer (with `chara` tEXt chunk).
 */
export function buildSillyTavernV2Png(card: CharacterCard): Buffer {
  let sourcePng: Buffer | null = null;
  if (card.avatarPath) {
    const filename = path.basename(card.avatarPath);
    const fullPath = path.join(AVATARS_DIR, filename);
    if (fs.existsSync(fullPath)) {
      const buf = fs.readFileSync(fullPath);
      if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
        sourcePng = buf;
      }
    }
  }
  if (!sourcePng) {
    sourcePng = Buffer.from(FALLBACK_PNG_BASE64, 'base64');
  }

  const v2Payload = {
    spec: 'chara_card_v2',
    spec_version: '2.0',
    data: {
      name: card.name,
      description: card.description,
      personality: card.personality,
      scenario: card.scenario,
      first_mes: card.firstMes,
      alternate_greetings: card.alternateGreetings || [],
      mes_example: card.mesExample,
      system_prompt: card.systemPrompt,
      post_history_instructions: card.postHistoryInstructions,
      creator_notes: card.creatorNotes,
      tags: card.tags || [],
      extensions: {},
    },
  };

  const base64Json = Buffer.from(JSON.stringify(v2Payload), 'utf8').toString('base64');
  const textChunkData = Buffer.concat([Buffer.from('chara', 'latin1'), Buffer.from([0]), Buffer.from(base64Json, 'latin1')]);
  const charaChunk = makePngChunk('tEXt', textChunkData);

  // Rebuild PNG chunks: strip any old chara/ccv3 tEXt chunks and insert new chara chunk right before IEND
  const signature = sourcePng.subarray(0, 8);
  const outChunks: Buffer[] = [signature];
  let offset = 8;
  let inserted = false;

  while (offset + 8 <= sourcePng.length) {
    const length = sourcePng.readUInt32BE(offset);
    const type = sourcePng.toString('ascii', offset + 4, offset + 8);
    const totalLen = 12 + length;
    if (offset + totalLen > sourcePng.length) break;

    const fullChunk = sourcePng.subarray(offset, offset + totalLen);
    if (type === 'tEXt') {
      const chunkData = sourcePng.subarray(offset + 8, offset + 8 + length);
      const nullIdx = chunkData.indexOf(0);
      const kw = nullIdx !== -1 ? chunkData.toString('latin1', 0, nullIdx).toLowerCase() : '';
      if (kw === 'chara' || kw === 'ccv3') {
        offset += totalLen;
        continue;
      }
    }

    if (type === 'IEND' && !inserted) {
      outChunks.push(charaChunk);
      inserted = true;
    }
    outChunks.push(fullChunk);
    offset += totalLen;
  }

  if (!inserted) {
    outChunks.push(charaChunk);
  }

  return Buffer.concat(outChunks);
}
