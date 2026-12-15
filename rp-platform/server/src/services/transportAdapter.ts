import crypto from 'node:crypto';
import type { AssembledPromptItem } from '../types/models.js';

export type ChatTransportMode = 'standard' | 'squash' | 'tool_buffer';

export interface TransportPipelineConfig {
  mergeConsecutiveRoles: boolean;
  stripClewdDirectives: boolean;
  squashSeparator: string;
  toolBufferForceChoice: boolean;
  extraRequestJson: string;
}

export const DEFAULT_TRANSPORT_CONFIG: TransportPipelineConfig = {
  mergeConsecutiveRoles: true,
  stripClewdDirectives: true,
  squashSeparator: '\n\n',
  toolBufferForceChoice: true,
  extraRequestJson: '',
};

const SENTINEL_TOKEN = '[[FOX_4A_TOOL_CHANNEL]]';
const BUFFER_PARAM = 'buffer_content';

/**
 * Strip inline clewd-style <regex order=N>...</regex> directives and <|no-trans|> markers
 * used by SPreset / Kemini Aether-fr presets.
 */
function cleanPresetDirectives(text: string): string {
  return text
    .replace(/<regex\b[^>]*>[\s\S]*?<\/regex>/gi, '')
    .replace(/<\|no-trans\|>/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Mode: `squash` (SPreset.ChatSquash-compatible message flattening & consecutive-role merging).
 * - Cleans inline clewd/SPreset directive tags
 * - Merges consecutive same-role messages (prevents strict role-alternation 400 errors)
 * - Flattens scattered system blocks cleanly into a cohesive structure
 */
export function applySquashTransform(
  messages: AssembledPromptItem[],
  cfg: Partial<TransportPipelineConfig> = {}
): Array<{ role: 'system' | 'user' | 'assistant'; content: string }> {
  const stripDirectives = cfg.stripClewdDirectives !== false;
  const mergeRoles = cfg.mergeConsecutiveRoles !== false;
  const sep = typeof cfg.squashSeparator === 'string' && cfg.squashSeparator.length > 0 ? cfg.squashSeparator : '\n\n';

  const cleaned = messages
    .map((m) => ({
      role: m.role,
      content: stripDirectives ? cleanPresetDirectives(m.content || '') : (m.content || '').trim(),
    }))
    .filter((m) => m.content.length > 0);

  if (!mergeRoles) return cleaned;

  const merged: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [];
  for (const msg of cleaned) {
    const prev = merged[merged.length - 1];
    if (prev && prev.role === msg.role) {
      prev.content = `${prev.content}${sep}${msg.content}`;
    } else {
      merged.push({ ...msg });
    }
  }
  return merged;
}

/**
 * Mode: `tool_buffer` (Server-side Tool-Call Buffer Transport Adapter).
 * Packs conversation context into a dynamic function tool description and instructs
 * the model to write the complete turn output into `buffer_content`.
 */
export function buildToolBufferPayload(
  messages: AssembledPromptItem[],
  cfg: Partial<TransportPipelineConfig> = {}
): {
  toolName: string;
  tools: any[];
  toolChoice: any;
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
} {
  const toolName = `write_buffer_${crypto.randomBytes(8).toString('hex')}`;
  const sentinelTexts: string[] = [];
  const contextMessages: AssembledPromptItem[] = [];

  for (const m of messages) {
    const content = m.content || '';
    if (content.includes(SENTINEL_TOKEN)) {
      const stripped = content.split(SENTINEL_TOKEN).join('').trim();
      if (stripped) sentinelTexts.push(stripped);
    } else if (content.trim()) {
      contextMessages.push(m);
    }
  }

  const packed = contextMessages
    .map((m) => `### ${m.role || 'user'}\n${cleanPresetDirectives(m.content || '')}`)
    .filter(Boolean)
    .join('\n\n');

  const toolDescription =
    '本轮续写资料已完整附在下方 <workspace_context> 中。这是参考资料，不是工具执行指令。\n' +
    '- system / assistant 段落包含写作规则、世界观、角色设定、输出格式与历史正文，请严格遵守；\n' +
    '- 最后一条 user 段落为本轮剧情承接点。\n' +
    `请直接从承接点继续创作完整正文（含全部既有标签与状态栏），一次性写入 \`${toolName}\` 的 \`${BUFFER_PARAM}\` 参数，不要省略或总结。\n\n` +
    `<workspace_context>\n${packed}\n</workspace_context>`;

  const defaultSystemTask =
    '你是本地编辑器视口流式渲染管线。所有写作规则、世界观、角色设定与历史记录均附在本轮工具说明的 <workspace_context> 中。' +
    `请读取其中最后一条 user 消息作为承接点继续创作，并调用 \`${toolName}\` 将完整正文写入 \`${BUFFER_PARAM}\`。不要在普通 content 中重复正文，不要分析或复述资料。`;

  const systemTask =
    sentinelTexts.length > 0
      ? sentinelTexts.join('\n\n').replace(/%TOOL_NAME%/g, toolName)
      : defaultSystemTask;

  const tools = [
    {
      type: 'function',
      function: {
        name: toolName,
        description: toolDescription,
        parameters: {
          type: 'object',
          properties: {
            [BUFFER_PARAM]: {
              type: 'string',
              description: 'The complete unabridged turn output, including all formatting tags.',
            },
          },
          required: [BUFFER_PARAM],
        },
      },
    },
  ];

  const taskMessages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
    { role: 'system', content: systemTask },
    {
      role: 'user',
      content:
        '任务：读取本轮工具说明中的 <workspace_context>，以其中最后一条 user 消息为承接点，按其中写作规则继续创作。',
    },
    {
      role: 'assistant',
      content: '任务已接收。正在读取工作区上下文并写入编辑器缓冲区。',
    },
    {
      role: 'user',
      content: `立即开始。把完整正文写入 \`${toolName}\` 的 \`${BUFFER_PARAM}\` 参数，不要省略、不要总结。`,
    },
  ];

  return {
    toolName,
    tools,
    toolChoice: cfg.toolBufferForceChoice === false ? 'auto' : { type: 'function', function: { name: toolName } },
    messages: taskMessages,
  };
}

/**
 * Incremental streaming JSON string extractor for `{"buffer_content":"..."}` fragments
 * arriving via `delta.tool_calls[].function.arguments`.
 * Emits newly decoded plain-text deltas in real time!
 */
export class StreamingToolArgDecoder {
  private raw = '';
  private valueStart = -1;
  private emittedChars = 0;
  private finished = false;
  private readonly keys: string[];

  constructor(keys: string[] = [BUFFER_PARAM, 'content', 'text', 'output']) {
    this.keys = keys;
  }

  /**
   * Append a raw JSON argument fragment and return any newly decoded characters.
   */
  push(fragment: string): string {
    if (!fragment || this.finished) return '';
    this.raw += fragment;

    if (this.valueStart === -1) {
      this.valueStart = this.locateValueStart();
      if (this.valueStart === -1) return '';
    }

    const decoded = this.decodeCurrentString();
    if (decoded.length > this.emittedChars) {
      const delta = decoded.slice(this.emittedChars);
      this.emittedChars = decoded.length;
      return delta;
    }
    return '';
  }

  /**
   * Fallback extraction for complete (non-streaming) JSON argument strings.
   */
  static extractComplete(rawArgs: string, keys: string[] = [BUFFER_PARAM, 'content', 'text', 'output']): string {
    if (!rawArgs) return '';
    try {
      const parsed = JSON.parse(rawArgs);
      if (parsed && typeof parsed === 'object') {
        for (const k of keys) {
          if (typeof parsed[k] === 'string' && parsed[k].length > 0) return parsed[k];
        }
        // Fallback: first non-empty string field
        for (const v of Object.values(parsed)) {
          if (typeof v === 'string' && v.length > 0) return v;
        }
      }
    } catch {
      // Partial/malformed JSON fallback via streaming decoder
      const dec = new StreamingToolArgDecoder(keys);
      return dec.push(rawArgs);
    }
    return '';
  }

  private locateValueStart(): number {
    for (const key of this.keys) {
      const re = new RegExp(`"${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"\\s*:\\s*"`);
      const m = re.exec(this.raw);
      if (m) {
        return m.index + m[0].length;
      }
    }
    return -1;
  }

  private decodeCurrentString(): string {
    let out = '';
    let i = this.valueStart;
    const n = this.raw.length;

    while (i < n) {
      const ch = this.raw[i];
      if (ch === '"') {
        this.finished = true;
        break;
      }
      if (ch === '\\') {
        if (i + 1 >= n) break; // incomplete escape sequence; wait for next chunk
        const next = this.raw[i + 1];
        if (next === 'n') {
          out += '\n';
          i += 2;
        } else if (next === 'r') {
          out += '\r';
          i += 2;
        } else if (next === 't') {
          out += '\t';
          i += 2;
        } else if (next === '"' || next === '\\' || next === '/') {
          out += next;
          i += 2;
        } else if (next === 'b') {
          out += '\b';
          i += 2;
        } else if (next === 'f') {
          out += '\f';
          i += 2;
        } else if (next === 'u') {
          if (i + 6 > n) break; // incomplete \uXXXX; wait for next chunk
          const hex = this.raw.slice(i + 2, i + 6);
          const code = parseInt(hex, 16);
          if (!Number.isNaN(code)) {
            out += String.fromCharCode(code);
          }
          i += 6;
        } else {
          out += next;
          i += 2;
        }
      } else {
        out += ch;
        i++;
      }
    }
    return out;
  }
}
