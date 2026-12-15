import type { AssembledPromptItem, ModelEndpoint, ModelRouterConfig } from '../types/models.js';
import {
  applySquashTransform,
  buildToolBufferPayload,
  DEFAULT_TRANSPORT_CONFIG,
  StreamingToolArgDecoder,
  type ChatTransportMode,
  type TransportPipelineConfig,
} from './transportAdapter.js';
import { db } from '../db/database.js';
import { logRuntime } from './runtimeLogger.js';

function getStoredTransportConfig(): TransportPipelineConfig {
  try {
    const row = db.prepare('SELECT value FROM app_config WHERE key = ?').get('transport_config') as
      | { value: string }
      | undefined;
    if (!row) return { ...DEFAULT_TRANSPORT_CONFIG };
    return { ...DEFAULT_TRANSPORT_CONFIG, ...JSON.parse(row.value || '{}') };
  } catch {
    return { ...DEFAULT_TRANSPORT_CONFIG };
  }
}

export function resolveEndpoint(
  router: ModelRouterConfig,
  role: 'main' | 'assistant' | keyof ModelRouterConfig['taskOverrides']
): ModelEndpoint {
  let targetId: string | null | undefined;
  if (role === 'main') {
    targetId = router.mainEndpointId;
  } else if (role === 'assistant') {
    targetId = router.assistantEndpointId || router.mainEndpointId;
  } else {
    targetId = router.taskOverrides?.[role] || router.assistantEndpointId || router.mainEndpointId;
  }

  const found = router.endpoints.find((e) => e.id === targetId) || router.endpoints[0];
  if (!found) {
    throw new Error('尚未配置任何模型接口，请先在设置中添加模型与 API Key');
  }
  if (!found.apiKey.trim()) {
    throw new Error(`模型「${found.name}」尚未填写 API Key，请先在「模型路由 & 设置」中配置`);
  }
  return found;
}

function safeParseJsonObject(raw?: string): Record<string, any> {
  if (!raw || !raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function normalizeOpenAIBase(baseUrl: string): string {
  const trimmed = (baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
  if (trimmed.endsWith('/chat/completions')) {
    return trimmed.slice(0, -'/chat/completions'.length);
  }
  if (trimmed.endsWith('/v1') || /\/v\d+$/.test(trimmed)) {
    return trimmed;
  }
  return `${trimmed}/v1`;
}

export async function fetchAvailableModels(endpoint: Pick<ModelEndpoint, 'provider' | 'baseUrl' | 'apiKey' | 'extraHeaders'>): Promise<string[]> {
  if (!endpoint.apiKey?.trim() && !endpoint.baseUrl?.includes('localhost') && !endpoint.baseUrl?.includes('127.0.0.1')) {
    throw new Error('请先填写 API Key 再获取可用模型');
  }
  const extraHeaders = safeParseJsonObject(endpoint.extraHeaders);

  if (endpoint.provider === 'gemini') {
    const base = (endpoint.baseUrl || 'https://generativelanguage.googleapis.com').replace(/\/+$/, '');
    const url = `${base}/v1beta/models?key=${encodeURIComponent(endpoint.apiKey.trim())}`;
    const res = await fetch(url, {
      headers: { ...extraHeaders },
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`获取 Gemini 模型列表失败 (${res.status}): ${errText.slice(0, 300)}`);
    }
    const data = (await res.json()) as { models?: Array<{ name: string; supportedGenerationMethods?: string[] }> };
    return (data.models || [])
      .filter((m) => !m.supportedGenerationMethods || m.supportedGenerationMethods.includes('generateContent'))
      .map((m) => m.name.replace(/^models\//, ''))
      .sort();
  }

  // OpenAI compatible
  const base = normalizeOpenAIBase(endpoint.baseUrl);
  const url = `${base}/models`;
  const headers: Record<string, string> = { ...extraHeaders };
  if (endpoint.apiKey?.trim()) {
    headers.Authorization = `Bearer ${endpoint.apiKey.trim()}`;
  }
  const res = await fetch(url, { headers });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`获取模型列表失败 (${res.status}): ${errText.slice(0, 300)}`);
  }
  const data = (await res.json()) as { data?: Array<{ id: string }>; models?: Array<{ id?: string; name?: string }> };
  if (Array.isArray(data.data)) {
    return data.data.map((m) => m.id).filter(Boolean).sort();
  }
  if (Array.isArray(data.models)) {
    return data.models.map((m) => String(m.id || m.name || '')).filter(Boolean).sort();
  }
  return [];
}

export async function testEndpointConnection(endpoint: ModelEndpoint): Promise<{ ok: true; latencyMs: number; reply: string }> {
  const start = Date.now();
  let reply = '';
  await streamChatCompletion({
    endpoint,
    messages: [{ role: 'user', content: 'Hi! Reply with "OK" only.', source: 'test', zone: 'dynamic_tail', estimatedTokens: 8 }],
    maxTokens: 32,
    temperature: 0.1,
    onChunk: (d) => {
      reply += d;
    },
  });
  return { ok: true, latencyMs: Date.now() - start, reply: reply.trim() || '(空响应，但接口连接成功)' };
}

export interface StreamOptions {
  endpoint: ModelEndpoint;
  messages: AssembledPromptItem[];
  temperature?: number;
  topP?: number;
  maxTokens?: number;
  retries?: number;
  transportMode?: ChatTransportMode;
  thinkingControl?: {
    suppressNative?: boolean;
    customSuppressBodyJson?: string;
    nativeEffort?: 'low' | 'medium' | 'high';
  };
  signal?: AbortSignal;
  onChunk: (deltaText: string) => void;
}

function isRetryableError(err: any): boolean {
  if (!err || err.name === 'AbortError') return false;
  const msg = String(err.message || '');
  return /\b(429|500|502|503|504)\b|fetch failed|ECONNRESET|ETIMEDOUT|network/i.test(msg);
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

export async function streamChatCompletion(opts: StreamOptions): Promise<string> {
  const maxRetries = Math.max(0, Math.min(3, opts.retries ?? 2));
  let attempt = 0;
  const startedAt = Date.now();
  const mode: ChatTransportMode = opts.transportMode || 'standard';
  const inputSummaryText = opts.messages
    .slice(-4)
    .map((m) => `[${m.role}] ${(m.content || '').slice(0, 600)}`)
    .join('\n---\n');

  while (true) {
    let emittedAnyChunk = false;
    try {
      const wrappedOpts: StreamOptions = {
        ...opts,
        onChunk: (delta) => {
          emittedAnyChunk = true;
          opts.onChunk(delta);
        },
      };
      const result =
        opts.endpoint.provider === 'gemini'
          ? await streamGeminiOfficial(wrappedOpts)
          : await streamOpenAICompatible(wrappedOpts);

      const sec = ((Date.now() - startedAt) / 1000).toFixed(2);
      logRuntime({
        level: 'info',
        category: 'llm',
        title: `模型回复完成 (${opts.endpoint.model})`,
        summary: `接口=${opts.endpoint.name} | 通道=${mode} | 输入${opts.messages.length}条 -> 输出${result.length}字 (${sec}s)`,
        meta: {
          endpoint: opts.endpoint.name,
          provider: opts.endpoint.provider,
          model: opts.endpoint.model,
          transportMode: mode,
          messageCount: opts.messages.length,
          outputChars: result.length,
          durationMs: Date.now() - startedAt,
        },
        inputPreview: inputSummaryText,
        outputPreview: result,
      });
      return result;
    } catch (err: any) {
      if (attempt >= maxRetries || emittedAnyChunk || !isRetryableError(err)) {
        const sec = ((Date.now() - startedAt) / 1000).toFixed(2);
        if (err?.name !== 'AbortError') {
          logRuntime({
            level: 'error',
            category: 'llm',
            title: `模型调用失败 (${opts.endpoint.model})`,
            summary: `接口=${opts.endpoint.name} | 通道=${mode} | 耗时${sec}s`,
            meta: {
              endpoint: opts.endpoint.name,
              provider: opts.endpoint.provider,
              model: opts.endpoint.model,
              transportMode: mode,
              durationMs: Date.now() - startedAt,
            },
            inputPreview: inputSummaryText,
            errorDetail: err?.message || String(err),
          });
        }
        throw err;
      }
      attempt++;
      logRuntime({
        level: 'warn',
        category: 'llm',
        title: `模型请求重试 (${attempt}/${maxRetries})`,
        summary: `接口=${opts.endpoint.name} | ${err?.message || '网络波动'}`,
      });
      await sleep(700 * attempt);
    }
  }
}

/**
 * Non-streaming helper for background assistant model tasks (JSON extraction, catalog, curator, memory, status).
 */
export async function completeAssistantTask(opts: {
  endpoint: ModelEndpoint;
  systemPrompt: string;
  userPrompt: string;
  temperature?: number;
  maxTokens?: number;
  retries?: number;
  signal?: AbortSignal;
}): Promise<string> {
  let out = '';
  await streamChatCompletion({
    endpoint: opts.endpoint,
    messages: [
      { role: 'system', content: opts.systemPrompt, source: 'assistant_sys', zone: 'static_cache', estimatedTokens: 0 },
      { role: 'user', content: opts.userPrompt, source: 'assistant_user', zone: 'dynamic_tail', estimatedTokens: 0 },
    ],
    temperature: opts.temperature ?? 0.2,
    maxTokens: Math.max(opts.maxTokens ?? 4096, opts.endpoint.maxTokens || 4096),
    retries: opts.retries ?? 2,
    signal: opts.signal,
    onChunk: (d) => {
      out += d;
    },
  });
  // Strip any <think>...</think> reasoning wrapper so JSON parsing stays clean
  return out.replace(/<(think(?:ing|_[^>\s]*)?|thought)>[\s\S]*?<\/\1>/gi, '').trim();
}

async function streamOpenAICompatible(opts: StreamOptions): Promise<string> {
  const base = normalizeOpenAIBase(opts.endpoint.baseUrl);
  const url = `${base}/chat/completions`;
  const extraHeaders = safeParseJsonObject(opts.endpoint.extraHeaders);
  const extraBody = safeParseJsonObject(opts.endpoint.extraBody);

  const mode: ChatTransportMode = opts.transportMode || 'standard';
  const transportCfg = getStoredTransportConfig();
  const nonSentinelMessages = opts.messages.filter((m) => !(m.content || '').includes('[[FOX_4A_TOOL_CHANNEL]]'));

  let requestMessages: Array<{ role: string; content: string }>;
  let toolBufferActive = false;
  let toolName = '';
  let toolsPayload: any[] | undefined;
  let toolChoicePayload: any;

  if (mode === 'tool_buffer') {
    const built = buildToolBufferPayload(opts.messages, transportCfg);
    requestMessages = built.messages;
    toolName = built.toolName;
    toolsPayload = built.tools;
    toolChoicePayload = built.toolChoice;
    toolBufferActive = true;
  } else if (mode === 'squash') {
    requestMessages = applySquashTransform(nonSentinelMessages, transportCfg);
  } else {
    requestMessages = nonSentinelMessages.map((m) => ({ role: m.role, content: m.content }));
  }

  const globalExtraBody = safeParseJsonObject(transportCfg.extraRequestJson);
  const payloadBody: Record<string, any> = {
    model: opts.endpoint.model,
    messages: requestMessages,
    temperature: opts.temperature ?? opts.endpoint.temperature,
    top_p: opts.topP ?? opts.endpoint.topP,
    max_tokens: opts.maxTokens ?? opts.endpoint.maxTokens,
    stream: true,
    ...globalExtraBody,
    ...extraBody,
  };

  if (toolBufferActive && toolsPayload) {
    payloadBody.tools = [...(Array.isArray(payloadBody.tools) ? payloadBody.tools : []), ...toolsPayload];
    payloadBody.tool_choice = toolChoicePayload;
  }

  if (typeof opts.endpoint.frequencyPenalty === 'number' && opts.endpoint.frequencyPenalty !== 0) {
    payloadBody.frequency_penalty = opts.endpoint.frequencyPenalty;
  }
  if (typeof opts.endpoint.presencePenalty === 'number' && opts.endpoint.presencePenalty !== 0) {
    payloadBody.presence_penalty = opts.endpoint.presencePenalty;
  }
  if (opts.thinkingControl?.suppressNative) {
    const customSuppress = safeParseJsonObject(opts.thinkingControl.customSuppressBodyJson);
    if (Object.keys(customSuppress).length > 0) {
      Object.assign(payloadBody, customSuppress);
    } else if (payloadBody.reasoning_effort === undefined) {
      payloadBody.reasoning_effort = 'none';
    }
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...extraHeaders,
  };
  if (opts.endpoint.apiKey?.trim()) {
    headers.Authorization = `Bearer ${opts.endpoint.apiKey.trim()}`;
  }

  let response = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(payloadBody),
    signal: opts.signal,
  });

  // Automatic 4xx fallback if upstream proxy rejects forced tool_choice -> retry once with tool_choice: 'auto'
  if (toolBufferActive && !response.ok && response.status >= 400 && response.status < 500) {
    const errText = await response.text().catch(() => '');
    if (/tool_choice|tool choice|function call|tool_calls/i.test(errText)) {
      payloadBody.tool_choice = 'auto';
      response = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(payloadBody),
        signal: opts.signal,
      });
    } else {
      throw new Error(`OpenAI 兼容接口报错 (${response.status}): ${errText.slice(0, 400)}`);
    }
  }

  if (!response.ok || !response.body) {
    const errText = await response.text().catch(() => '');
    throw new Error(`OpenAI 兼容接口报错 (${response.status}): ${errText.slice(0, 400)}`);
  }

  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    const data = (await response.json()) as any;
    const msgObj = data.choices?.[0]?.message;
    let text = msgObj?.content || '';
    if (toolBufferActive && Array.isArray(msgObj?.tool_calls)) {
      const tc = msgObj.tool_calls.find((t: any) => t?.function?.name === toolName) || msgObj.tool_calls[0];
      const extracted = StreamingToolArgDecoder.extractComplete(tc?.function?.arguments || '');
      if (extracted) text = extracted;
    }
    if (text) opts.onChunk(text);
    return text;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let fullText = '';
  let inReasoning = false;
  const toolDecoder = toolBufferActive ? new StreamingToolArgDecoder() : null;
  let emittedToolText = false;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;
      try {
        const parsed = JSON.parse(payload);
        const choiceDelta = parsed.choices?.[0]?.delta;
        const reasoning = choiceDelta?.reasoning_content ?? choiceDelta?.reasoning;
        const content = choiceDelta?.content;
        const toolCalls = choiceDelta?.tool_calls;

        if (typeof reasoning === 'string' && reasoning.length > 0) {
          if (!inReasoning) {
            inReasoning = true;
            fullText += '<think>';
            opts.onChunk('<think>');
          }
          fullText += reasoning;
          opts.onChunk(reasoning);
        }

        if (toolDecoder && Array.isArray(toolCalls)) {
          for (const tc of toolCalls) {
            const argFrag = tc?.function?.arguments;
            if (typeof argFrag === 'string' && argFrag.length > 0) {
              const decodedDelta = toolDecoder.push(argFrag);
              if (decodedDelta) {
                if (inReasoning) {
                  inReasoning = false;
                  fullText += '</think>\n';
                  opts.onChunk('</think>\n');
                }
                emittedToolText = true;
                fullText += decodedDelta;
                opts.onChunk(decodedDelta);
              }
            }
          }
        }

        if (typeof content === 'string' && content.length > 0 && !emittedToolText) {
          if (inReasoning) {
            inReasoning = false;
            fullText += '</think>\n';
            opts.onChunk('</think>\n');
          }
          fullText += content;
          opts.onChunk(content);
        }
      } catch {
        // Skip partial JSON lines
      }
    }
  }

  if (inReasoning) {
    fullText += '</think>\n';
    opts.onChunk('</think>\n');
  }

  return fullText;
}

async function streamGeminiOfficial(opts: StreamOptions): Promise<string> {
  const base = (opts.endpoint.baseUrl || 'https://generativelanguage.googleapis.com').replace(/\/+$/, '');
  const url = `${base}/v1beta/models/${encodeURIComponent(opts.endpoint.model)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(opts.endpoint.apiKey.trim())}`;
  const extraHeaders = safeParseJsonObject(opts.endpoint.extraHeaders);
  const extraBody = safeParseJsonObject(opts.endpoint.extraBody);

  const systemParts: string[] = [];
  const contents: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = [];

  for (const m of opts.messages) {
    if (m.role === 'system' && contents.length === 0) {
      systemParts.push(m.content);
    } else {
      const geminiRole: 'user' | 'model' = m.role === 'assistant' ? 'model' : 'user';
      const text = m.role === 'system' ? `[System Instruction]\n${m.content}` : m.content;
      const last = contents[contents.length - 1];
      if (last && last.role === geminiRole) {
        last.parts[0].text += `\n\n${text}`;
      } else {
        contents.push({ role: geminiRole, parts: [{ text }] });
      }
    }
  }

  if (contents.length === 0) {
    contents.push({ role: 'user', parts: [{ text: '请开始角色扮演。' }] });
  }

  const generationConfig: Record<string, any> = {
    temperature: opts.temperature ?? opts.endpoint.temperature,
    topP: opts.topP ?? opts.endpoint.topP,
    maxOutputTokens: opts.maxTokens ?? opts.endpoint.maxTokens,
    ...(extraBody.generationConfig || {}),
  };

  if (opts.thinkingControl?.suppressNative && !generationConfig.thinkingConfig) {
    generationConfig.thinkingConfig = { thinkingBudget: 0 };
  }
  if (typeof opts.endpoint.topK === 'number' && opts.endpoint.topK > 0) {
    generationConfig.topK = opts.endpoint.topK;
  }
  if (opts.thinkingControl?.suppressNative) {
    const customSuppress = safeParseJsonObject(opts.thinkingControl.customSuppressBodyJson);
    if (Object.keys(customSuppress).length > 0) {
      Object.assign(generationConfig, customSuppress);
    } else if (!generationConfig.thinkingConfig) {
      generationConfig.thinkingConfig = { thinkingBudget: 0 };
    }
  }

  const { generationConfig: _ignored, ...restExtraBody } = extraBody;
  const body: Record<string, any> = {
    contents,
    generationConfig,
    ...restExtraBody,
  };
  if (systemParts.length > 0) {
    body.systemInstruction = { parts: [{ text: systemParts.join('\n\n') }] };
  }

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...extraHeaders,
    },
    body: JSON.stringify(body),
    signal: opts.signal,
  });

  if (!response.ok || !response.body) {
    const errText = await response.text().catch(() => '');
    throw new Error(`Gemini 官方接口报错 (${response.status}): ${errText.slice(0, 400)}`);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let fullText = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (!payload) continue;
      try {
        const parsed = JSON.parse(payload);
        const parts = parsed.candidates?.[0]?.content?.parts || [];
        for (const p of parts) {
          if (typeof p.text === 'string' && !p.thought) {
            fullText += p.text;
            opts.onChunk(p.text);
          }
        }
      } catch {
        // Skip partial JSON
      }
    }
  }

  return fullText;
}
