import type {
  AgentAction,
  AgentActionResult,
  AgentProfile,
  AgentSession,
  AssembledPromptResult,
  BuiltinPromptItem,
  ChatBgTaskStatus,
  CharacterCard,
  ChatDirectorState,
  ChatMessage,
  ChatSession,
  ConflictWarning,
  LiveOutline6D,
  Lorebook,
  MemoryEntity,
  MemoryEvent,
  ModelRouterConfig,
  Persona,
  Phase2Config,
  PluginItem,
  Preset,
  QuickReplyItem,
  RegexRule,
  ScriptItem,
  ScriptScope,
  StatusSnapshot,
  StatusTemplate,
  WorldClockState,
} from './types';

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
    throw new Error(err.error || `请求失败 (${res.status})`);
  }
  return res.json();
}

export const api = {
  // Config
  getModelRouter: () => req<ModelRouterConfig>('/api/config/model-router'),
  saveModelRouter: (cfg: ModelRouterConfig) =>
    req<ModelRouterConfig>('/api/config/model-router', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cfg),
    }),
  fetchModels: (ep: { provider: string; baseUrl: string; apiKey: string; extraHeaders?: string }) =>
    req<{ models: string[] }>('/api/config/fetch-models', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(ep),
    }),
  testEndpoint: (ep: any) =>
    req<{ ok: true; latencyMs: number; reply: string }>('/api/config/test-endpoint', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(ep),
    }),
  getQuickReplies: () => req<QuickReplyItem[]>('/api/config/quick-replies'),
  saveQuickReplies: (list: QuickReplyItem[]) =>
    req<QuickReplyItem[]>('/api/config/quick-replies', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(list),
    }),
  getPhase2Config: () => req<Phase2Config>('/api/config/phase2'),
  savePhase2Config: (cfg: Phase2Config) =>
    req<Phase2Config>('/api/config/phase2', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cfg),
    }),
  detectConflicts: (data: { presetId?: string; characterId?: string }) =>
    req<{ warnings: ConflictWarning[] }>('/api/config/detect-conflicts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),

  // Characters
  listCharacters: () => req<CharacterCard[]>('/api/characters'),
  importCharacter: (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return req<CharacterCard>('/api/characters/import', { method: 'POST', body: fd });
  },
  createCharacter: (data: Partial<CharacterCard>) =>
    req<CharacterCard>('/api/characters', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),
  updateCharacter: (id: string, data: Partial<CharacterCard>) =>
    req<CharacterCard>(`/api/characters/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),
  suggestCharacterTags: (id: string) =>
    req<{
      suggestions: Array<{
        tag: string;
        isExisting: boolean;
        alreadyOnCard: boolean;
        reason: string;
      }>;
    }>(`/api/characters/${id}/suggest-tags`, { method: 'POST' }),
  uploadCharacterAvatar: (id: string, file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return req<CharacterCard>(`/api/characters/${id}/avatar`, { method: 'POST', body: fd });
  },
  duplicateCharacter: (id: string) =>
    req<CharacterCard>(`/api/characters/${id}/duplicate`, { method: 'POST' }),
  batchUpdateCharacterTags: (data: { characterIds: string[]; addTags?: string[]; removeTags?: string[] }) =>
    req<{ ok: boolean; updatedCount: number }>('/api/characters/batch-tags', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),
  getCharacterLinkedAssets: (id: string) =>
    req<{
      lorebooks: Array<{ id: string; name: string; entryCount: number; sharedWithOtherCount: number }>;
      regexRules: Array<{ id: string; name: string }>;
      scripts: Array<{ id: string; name: string }>;
      statusTemplates: Array<{ id: string; name: string }>;
      plugins: Array<{ id: string; name: string; icon: string }>;
      chatCount: number;
    }>(`/api/characters/${id}/linked-assets`),
  updateCharacterCardFile: (
    id: string,
    file: File,
    opts: {
      lorebookStrategy: 'replace' | 'keep' | 'append';
      deleteOldLorebookIds?: string[];
      syncRegex?: boolean;
      syncScripts?: boolean;
      updateAvatar?: boolean;
    }
  ) => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('lorebookStrategy', opts.lorebookStrategy);
    fd.append('deleteOldLorebookIds', JSON.stringify(opts.deleteOldLorebookIds || []));
    fd.append('syncRegex', opts.syncRegex === false ? '0' : '1');
    fd.append('syncScripts', opts.syncScripts === false ? '0' : '1');
    fd.append('updateAvatar', opts.updateAvatar === false ? '0' : '1');
    return req<{
      character: CharacterCard;
      newLorebook: { id: string; name: string; entryCount: number } | null;
      importedRegexCount: number;
      importedScriptCount: number;
      deletedOldLorebookCount: number;
    }>(`/api/characters/${id}/update-card`, { method: 'POST', body: fd });
  },
  deleteCharacter: (
    id: string,
    options?: {
      selective?: boolean;
      deleteLorebookIds?: string[];
      deleteRegexIds?: string[];
      deleteScriptIds?: string[];
      deleteStatusTemplateIds?: string[];
      deletePluginIds?: string[];
    }
  ) =>
    req<{ ok: boolean }>(`/api/characters/${id}`, {
      method: 'DELETE',
      headers: options ? { 'Content-Type': 'application/json' } : undefined,
      body: options ? JSON.stringify(options) : undefined,
    }),

  // Personas
  listPersonas: () => req<Persona[]>('/api/personas'),
  createPersona: (data: Partial<Persona>) =>
    req<Persona>('/api/personas', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),
  updatePersona: (id: string, data: Partial<Persona>) =>
    req<Persona>(`/api/personas/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),
  deletePersona: (id: string) => req<{ ok: boolean }>(`/api/personas/${id}`, { method: 'DELETE' }),

  // Lorebooks
  listLorebooks: () => req<Lorebook[]>('/api/lorebooks'),
  importLorebook: (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return req<Lorebook>('/api/lorebooks/import', { method: 'POST', body: fd });
  },
  createLorebook: (data: Partial<Lorebook>) =>
    req<Lorebook>('/api/lorebooks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),
  updateLorebook: (id: string, data: Partial<Lorebook>) =>
    req<Lorebook>(`/api/lorebooks/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),
  generateLorebookCatalog: (id: string, forceAll = false) =>
    req<{ lorebook: Lorebook; generatedCount: number }>(`/api/lorebooks/${id}/generate-catalog`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ forceAll }),
    }),
  getLorebookLinkedAssets: (id: string) =>
    req<{
      statusTemplates: Array<{ id: string; name: string }>;
      usedByCharacters: string[];
      usedByPersonas: string[];
    }>(`/api/lorebooks/${id}/linked-assets`),
  deleteLorebook: (id: string, options?: { selective?: boolean; deleteStatusTemplateIds?: string[] }) =>
    req<{ ok: boolean }>(`/api/lorebooks/${id}`, {
      method: 'DELETE',
      headers: options ? { 'Content-Type': 'application/json' } : undefined,
      body: options ? JSON.stringify(options) : undefined,
    }),

  // Presets
  listPresets: () => req<Preset[]>('/api/presets'),
  createPreset: (data?: Partial<Preset>) =>
    req<Preset>('/api/presets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data || {}),
    }),
  importPreset: (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return req<Preset>('/api/presets/import', { method: 'POST', body: fd });
  },
  activatePreset: (id: string) => req<Preset>(`/api/presets/${id}/activate`, { method: 'PUT' }),
  updatePreset: (id: string, data: Partial<Preset>) =>
    req<Preset>(`/api/presets/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),
  duplicatePreset: (id: string) => req<Preset>(`/api/presets/${id}/duplicate`, { method: 'POST' }),
  getPresetLinkedAssets: (id: string) =>
    req<{
      regexRules: Array<{ id: string; name: string }>;
      scripts: Array<{ id: string; name: string }>;
      statusTemplates: Array<{ id: string; name: string }>;
      plugins: Array<{ id: string; name: string; icon: string }>;
    }>(`/api/presets/${id}/linked-assets`),
  deletePreset: (
    id: string,
    options?: {
      selective?: boolean;
      deleteRegexIds?: string[];
      deleteScriptIds?: string[];
      deleteStatusTemplateIds?: string[];
      deletePluginIds?: string[];
    }
  ) =>
    req<{ ok: boolean }>(`/api/presets/${id}`, {
      method: 'DELETE',
      headers: options ? { 'Content-Type': 'application/json' } : undefined,
      body: options ? JSON.stringify(options) : undefined,
    }),

  // Regex
  listRegex: () => req<RegexRule[]>('/api/regex'),
  importRegex: (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return req<RegexRule[]>('/api/regex/import', { method: 'POST', body: fd });
  },
  createRegex: (data: Partial<RegexRule>) =>
    req<RegexRule>('/api/regex', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),
  updateRegex: (id: string, data: Partial<RegexRule>) =>
    req<RegexRule>(`/api/regex/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),
  deleteRegex: (id: string) => req<{ ok: boolean }>(`/api/regex/${id}`, { method: 'DELETE' }),

  // Chats
  listChats: (characterId?: string) =>
    req<ChatSession[]>(characterId ? `/api/chats?characterId=${encodeURIComponent(characterId)}` : '/api/chats'),
  createChat: (data: { characterId: string; title?: string; greetingIndex?: number }) =>
    req<{ chat: ChatSession; messages: ChatMessage[] }>('/api/chats', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),
  getChat: (id: string) => req<{ chat: ChatSession; messages: ChatMessage[] }>(`/api/chats/${id}`),
  updateChat: (id: string, data: Partial<ChatSession>) =>
    req<ChatSession>(`/api/chats/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),
  deleteChat: (id: string) => req<{ ok: boolean }>(`/api/chats/${id}`, { method: 'DELETE' }),
  inspectPrompt: (chatId: string, draftUserMessage?: string, runAiCurator = false) =>
    req<AssembledPromptResult>(`/api/chats/${chatId}/inspect-prompt`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ draftUserMessage, runAiCurator }),
    }),
  updateMessage: (chatId: string, msgId: string, data: { content?: string; activeSwipe?: number }) =>
    req<ChatMessage>(`/api/chats/${chatId}/messages/${msgId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),
  deleteMessage: (chatId: string, msgId: string, truncateAfter = false) =>
    req<{ ok: boolean }>(`/api/chats/${chatId}/messages/${msgId}?truncateAfter=${truncateAfter}`, {
      method: 'DELETE',
    }),
  branchChat: (chatId: string, fromMessageId: string, title?: string) =>
    req<{ chat: ChatSession; messages: ChatMessage[] }>(`/api/chats/${chatId}/branch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fromMessageId, title }),
    }),
  importChatJsonl: (characterId: string, file: File) => {
    const fd = new FormData();
    fd.append('characterId', characterId);
    fd.append('file', file);
    return req<{ chat: ChatSession; messages: ChatMessage[] }>('/api/chats/import-jsonl', {
      method: 'POST',
      body: fd,
    });
  },

  // Dual-Track Memory
  getChatMemory: (chatId: string) =>
    req<{ events: MemoryEvent[]; entities: MemoryEntity[]; extracting: boolean }>(`/api/memory/${chatId}`),
  extractChatMemory: (chatId: string) =>
    req<{ event: MemoryEvent | null; patchedCount: number; memory: { events: MemoryEvent[]; entities: MemoryEntity[] } }>(
      `/api/memory/${chatId}/extract`,
      { method: 'POST' }
    ),
  createMemoryEvent: (chatId: string, data: Partial<MemoryEvent>) =>
    req<MemoryEvent>(`/api/memory/${chatId}/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),
  deleteMemoryEvent: (chatId: string, eventId: string) =>
    req<{ ok: boolean }>(`/api/memory/${chatId}/events/${eventId}`, { method: 'DELETE' }),
  createMemoryEntity: (chatId: string, data: Partial<MemoryEntity>) =>
    req<MemoryEntity>(`/api/memory/${chatId}/entities`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),
  deleteMemoryEntity: (chatId: string, entityId: string) =>
    req<{ ok: boolean }>(`/api/memory/${chatId}/entities/${entityId}`, { method: 'DELETE' }),
  updateMemoryEntity: (chatId: string, entityId: string, data: Partial<MemoryEntity>) =>
    req<MemoryEntity>(`/api/memory/${chatId}/entities/${entityId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),
  promoteEntityToLorebook: (chatId: string, entityId: string) =>
    req<{ ok: boolean; lorebookId: string; lorebookName: string; entityName: string }>(
      `/api/memory/${chatId}/entities/${entityId}/promote-lorebook`,
      { method: 'POST' }
    ),

  // Open Status Center
  listStatusTemplates: () => req<{ templates: StatusTemplate[]; customTags: string[] }>('/api/status/templates'),
  createStatusTemplate: (data: Partial<StatusTemplate>) =>
    req<StatusTemplate>('/api/status/templates', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),
  updateStatusTemplate: (id: string, data: Partial<StatusTemplate>) =>
    req<StatusTemplate>(`/api/status/templates/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),
  deleteStatusTemplate: (id: string) => req<{ ok: boolean }>(`/api/status/templates/${id}`, { method: 'DELETE' }),
  getChatStatuses: (chatId: string) =>
    req<{
      statuses: StatusSnapshot[];
      statData?: Record<string, any>;
      analyzing: boolean;
      customTags: string[];
      detectedTags?: string[];
    }>(`/api/status/chat/${chatId}`),
  rescanChatStatuses: (chatId: string) =>
    req<{
      statuses: StatusSnapshot[];
      statData?: Record<string, any>;
      customTags: string[];
      detectedTags?: string[];
    }>(`/api/status/chat/${chatId}/rescan`, { method: 'POST' }),
  analyzeChatStatuses: (chatId: string, templateId?: string) =>
    req<{ updatedCount: number; statuses: StatusSnapshot[] }>(`/api/status/chat/${chatId}/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ templateId }),
    }),

  // Phase 3: Director Engine
  getDirectorState: (chatId: string) => req<ChatDirectorState>(`/api/director/${chatId}`),
  saveDirectorState: (chatId: string, patch: Partial<ChatDirectorState>) =>
    req<ChatDirectorState>(`/api/director/${chatId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    }),
  generateOutline: (chatId: string, instruction = '') =>
    req<ChatDirectorState>(`/api/director/${chatId}/generate-outline`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ instruction }),
    }),
  reviseOutline: (chatId: string, instruction = '') =>
    req<ChatDirectorState>(`/api/director/${chatId}/revise-outline`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ instruction }),
    }),
  rollLiveOutline: (chatId: string) =>
    req<{ liveOutline: LiveOutline6D }>(`/api/director/${chatId}/roll-outline`, { method: 'POST' }),
  generatePlotNudges: (chatId: string) =>
    req<{ options: Array<{ style: string; title: string; instruction: string }> }>(
      `/api/director/${chatId}/generate-nudges`,
      { method: 'POST' }
    ),
  assistUserInput: (chatId: string, intent: string) =>
    req<{ suggestion: string }>(`/api/director/${chatId}/assist-input`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ intent }),
    }),
  syncWorldClock: (chatId: string) =>
    req<{ worldClock: WorldClockState }>(`/api/director/${chatId}/sync-clock`, { method: 'POST' }),
  analyzeUserPreferences: (chatId: string) =>
    req<{ userPreferences: { enabled: boolean; profileText: string } }>(
      `/api/director/${chatId}/analyze-preferences`,
      { method: 'POST' }
    ),
  webSearch: (query: string) =>
    req<{ query: string; results: Array<{ title: string; url: string; snippet: string }> }>('/api/director/web-search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query }),
    }),

  // Scripts (Milestone 3.3 - Independent Scripts Module)
  listScripts: (params?: { scope?: ScriptScope; targetId?: string }) => {
    const qs = new URLSearchParams();
    if (params?.scope) qs.set('scope', params.scope);
    if (params?.targetId) qs.set('targetId', params.targetId);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return req<ScriptItem[]>(`/api/scripts${suffix}`);
  },
  getChatScripts: (chatId: string) =>
    req<{ globalDisabled: boolean; scripts: ScriptItem[] }>(`/api/scripts/for-chat/${chatId}`),
  setScriptsGlobalMute: (globalDisabled: boolean) =>
    req<{ ok: boolean; globalDisabled: boolean }>('/api/scripts/global-mute', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ globalDisabled }),
    }),
  createScript: (body: Partial<ScriptItem>) =>
    req<ScriptItem>('/api/scripts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  updateScript: (id: string, body: Partial<ScriptItem>) =>
    req<ScriptItem>(`/api/scripts/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  deleteScript: (id: string) => req(`/api/scripts/${id}`, { method: 'DELETE' }),
  importScripts: (file: File, scope: ScriptScope = 'global', targetId?: string) => {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('scope', scope);
    if (targetId) fd.append('targetId', targetId);
    return req<{ count: number; scripts: ScriptItem[] }>('/api/scripts/import', {
      method: 'POST',
      body: fd,
    });
  },
  rescanEmbeddedScripts: () =>
    req<{ scannedCharacters: number; scannedPresets: number; added: number; updated: number; scripts: ScriptItem[] }>(
      '/api/scripts/rescan',
      { method: 'POST' }
    ),
  diagnoseScript: (id: string) =>
    req<{ ok: boolean; report: string }>(`/api/scripts/${id}/diagnose`, { method: 'POST' }),
  migrateScriptPreview: (id: string, target: 'status_template' | 'plugin') =>
    req<{ ok: boolean; target: 'status_template' | 'plugin'; draft: Record<string, any> }>(
      `/api/scripts/${id}/migrate-preview`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target }),
      }
    ),
  migrateScriptApply: (
    id: string,
    body: { target: 'status_template' | 'plugin'; draft: Record<string, any>; disableOriginal: boolean }
  ) =>
    req<{ ok: boolean; target: string; createdId: string; disabledOriginal: boolean; scope: string; targetId: string | null }>(
      `/api/scripts/${id}/migrate-apply`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }
    ),
  getScriptExportUrl: (id: string) => `/api/scripts/${id}/export`,

  // Plugins (Milestone 3.4 - Independent Plugins Module & AetherSDK)
  listPlugins: () => req<PluginItem[]>('/api/plugins'),
  createPlugin: (body: Partial<PluginItem>) =>
    req<PluginItem>('/api/plugins', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  updatePlugin: (id: string, body: Partial<PluginItem>) =>
    req<PluginItem>(`/api/plugins/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  deletePlugin: (id: string) => req(`/api/plugins/${id}`, { method: 'DELETE' }),
  importPlugin: (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return req<{ updated: boolean; plugin: PluginItem }>('/api/plugins/import', {
      method: 'POST',
      body: fd,
    });
  },
  setPluginStorage: (id: string, key: string, value: any) =>
    req<{ ok: boolean; storageData: Record<string, any> }>(`/api/plugins/${id}/storage`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key, value }),
    }),
  getPluginExportUrl: (id: string) => `/api/plugins/${id}/export`,

  // Platform Agent Mode (Milestone 3.5 & 3.5.5)
  listAgentProfiles: () => req<AgentProfile[]>('/api/agent/profiles'),
  createAgentProfile: (body: Partial<AgentProfile>) =>
    req<AgentProfile>('/api/agent/profiles', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  updateAgentProfile: (id: string, body: Partial<AgentProfile>) =>
    req<AgentProfile>(`/api/agent/profiles/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  deleteAgentProfile: (id: string) => req(`/api/agent/profiles/${id}`, { method: 'DELETE' }),

  listAgentSessions: () => req<AgentSession[]>('/api/agent/sessions'),
  createAgentSession: (body?: Partial<AgentSession>) =>
    req<AgentSession>('/api/agent/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {}),
    }),
  updateAgentSession: (id: string, body: Partial<AgentSession>) =>
    req<AgentSession>(`/api/agent/sessions/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  clearAgentSession: (id: string) =>
    req<AgentSession>(`/api/agent/sessions/${id}/clear`, { method: 'POST' }),
  deleteAgentSession: (id: string) => req(`/api/agent/sessions/${id}`, { method: 'DELETE' }),

  agentPlan: (body: {
    sessionId?: string;
    message: string;
    history?: Array<{ role: 'user' | 'assistant'; content: string }>;
    modelTarget?: 'assistant' | 'main';
    profileId?: string;
    pinnedCharacterIds?: string[];
    pinnedLorebookIds?: string[];
    pinnedPresetIds?: string[];
    autoExecute?: boolean;
  }) =>
    req<{
      reply: string;
      actions: AgentAction[];
      executed: boolean;
      results: AgentActionResult[];
      userMessageId?: string;
      assistantMessageId?: string;
    }>('/api/agent/plan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  agentExecute: (actions: AgentAction[], meta?: { sessionId?: string; messageId?: string }) =>
    req<{ ok: boolean; results: AgentActionResult[] }>('/api/agent/execute', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ actions, ...(meta || {}) }),
    }),

  // Milestone 3.6: Built-in AI Prompt Studio, Full ZIP Backup & Bg Task Status
  listBuiltinPrompts: () => req<{ prompts: BuiltinPromptItem[] }>('/api/config/prompts'),
  saveBuiltinPrompts: (overrides: Record<string, string>) =>
    req<{ ok: boolean; prompts: BuiltinPromptItem[] }>('/api/config/prompts', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ overrides }),
    }),
  resetBuiltinPrompts: (key?: string) =>
    req<{ ok: boolean; prompts: BuiltinPromptItem[] }>('/api/config/prompts/reset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(key ? { key } : {}),
    }),
  importBuiltinPrompts: (overrides: Record<string, string>) =>
    req<{ ok: boolean; prompts: BuiltinPromptItem[] }>('/api/config/prompts/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ overrides }),
    }),
  getPromptsExportUrl: () => '/api/config/prompts/export',
  getBackupZipUrl: () => '/api/config/backup-zip',
  restoreBackupZip: (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return req<{ ok: boolean; restoredAvatarsCount: number; message: string }>('/api/config/restore-zip', {
      method: 'POST',
      body: fd,
    });
  },
  getChatBgStatus: (chatId: string) => req<ChatBgTaskStatus>(`/api/chats/${chatId}/bg-status`),
  getChatVariables: (chatId: string) => req<{ statData: Record<string, any> }>(`/api/chats/${chatId}/variables`),
  saveChatVariables: (chatId: string, statData: Record<string, any>) =>
    req<{ ok: boolean; statData: Record<string, any> }>(`/api/chats/${chatId}/variables`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ statData }),
    }),
  getThWorldbooks: (chatId: string) =>
    req<{ primary: string | null; additional: string[]; chatBookName: string | null; allNames: string[] }>(
      `/api/chats/${chatId}/th-worldbooks`
    ),
  getOrCreateThChatWorldbook: (chatId: string, name?: string) =>
    req<{ ok: boolean; id: string; name: string }>(`/api/chats/${chatId}/th-worldbooks/chat-book`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
    }),
  getThWorldbookEntries: (chatId: string, name?: string) =>
    req<{ id?: string; name: string; entries: any[] }>(
      `/api/chats/${chatId}/th-worldbooks/entries${name ? `?name=${encodeURIComponent(name)}` : ''}`
    ),
  saveThWorldbookEntries: (chatId: string, name: string, entries: any[]) =>
    req<{ ok: boolean; id: string; name: string; count: number }>(`/api/chats/${chatId}/th-worldbooks/entries`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, entries }),
    }),
  thGenerate: (chatId: string, opts: Record<string, any>) =>
    req<{ ok: boolean; text: string }>(`/api/chats/${chatId}/th-generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(opts || {}),
    }),

  // Runtime Logs & Diagnostics
  getRuntimeLogs: (opts?: { category?: string; level?: string; limit?: number }) => {
    const q = new URLSearchParams();
    if (opts?.category) q.set('category', opts.category);
    if (opts?.level) q.set('level', opts.level);
    if (opts?.limit) q.set('limit', String(opts.limit));
    return req<{ logs: RuntimeLogItem[] }>(`/api/logs?${q.toString()}`);
  },
  getDiagnosticReport: () => req<{ report: string }>('/api/logs/report'),
  clearRuntimeLogs: () => req<{ ok: boolean }>('/api/logs', { method: 'DELETE' }),

  // Open-Framework Theme & Transport Pipeline Config
  getUiThemes: () => req<import('./types').UiThemeConfig>('/api/config/themes'),
  saveUiThemes: (cfg: import('./types').UiThemeConfig) =>
    req<import('./types').UiThemeConfig>('/api/config/themes', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cfg),
    }),
  getTransportConfig: () => req<import('./types').TransportPipelineConfig>('/api/config/transport'),
  saveTransportConfig: (cfg: import('./types').TransportPipelineConfig) =>
    req<import('./types').TransportPipelineConfig>('/api/config/transport', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cfg),
    }),
};

export interface RuntimeLogItem {
  id: string;
  timestamp: string;
  level: 'info' | 'warn' | 'error';
  category: string;
  title: string;
  summary: string;
  meta?: Record<string, any>;
  inputPreview?: string;
  outputPreview?: string;
  errorDetail?: string;
}

export async function consumeSSE(
  url: string,
  body: Record<string, any>,
  handlers: {
    onEvent: (event: string, data: any) => void;
    signal?: AbortSignal;
  }
): Promise<void> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: handlers.signal,
  });
  if (!res.ok || !res.body) {
    throw new Error(`流式请求失败 (${res.status})`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const blocks = buffer.split('\n\n');
    buffer = blocks.pop() ?? '';

    for (const block of blocks) {
      let eventName = 'message';
      let dataStr = '';
      for (const line of block.split('\n')) {
        if (line.startsWith('event:')) eventName = line.slice(6).trim();
        else if (line.startsWith('data:')) dataStr += line.slice(5).trim();
      }
      if (dataStr) {
        try {
          handlers.onEvent(eventName, JSON.parse(dataStr));
        } catch {
          // ignore
        }
      }
    }
  }
}
