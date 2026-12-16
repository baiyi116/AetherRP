export interface ModelEndpoint {
  id: string;
  name: string;
  provider: 'gemini' | 'openai_compatible';
  baseUrl: string;
  apiKey: string;
  model: string;
  temperature: number;
  topP: number;
  topK?: number;
  frequencyPenalty?: number;
  presencePenalty?: number;
  maxTokens: number;
  contextLimit: number;
  extraHeaders?: string; // JSON object string
  extraBody?: string; // JSON object string (e.g. thinkingConfig, reasoning_effort, safetySettings)
}

export interface ModelRouterConfig {
  endpoints: ModelEndpoint[];
  mainEndpointId: string | null;
  assistantEndpointId: string | null;
  taskOverrides: {
    lorebookCurator?: string | null;
    lorebookCatalog?: string | null;
    memoryLedger?: string | null;
    entityUpdate?: string | null;
    statusAnalysis?: string | null;
    outline?: string | null;
    preTurnJudge?: string | null;
    assistInput?: string | null;
    worldClock?: string | null;
  };
}

export interface CharacterCardMeta {
  sourceUrl?: string;
  author?: string;
  notes?: string;
  customFields?: Array<{ key: string; value: string }>;
}

export interface CharacterCard {
  id: string;
  name: string;
  avatarPath: string | null;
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
  cardMeta?: CharacterCardMeta;
  antiSlopWhitelist?: string[];
  specVersion: string;
  rawCardJson: string | null;
  linkedLorebookId: string | null;
  linkedLorebookIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface Persona {
  id: string;
  name: string;
  description: string;
  isDefault: boolean;
  linkedLorebookIds: string[];
  createdAt: string;
}

export interface LorebookEntry {
  uid: string;
  title: string;
  keys: string[];
  secondaryKeys: string[];
  content: string;
  enabled: boolean;
  constant: boolean;
  selective: boolean;
  order: number;
  position: 'before_char' | 'after_char' | 'at_depth' | 'top_static';
  depth: number;
  role: 'system' | 'user' | 'assistant';
  probability: number;
  excludeRecursion: boolean;
  summary?: string; // Reserved for Phase 2 AI catalog
}

export interface Lorebook {
  id: string;
  name: string;
  description: string;
  enabledGlobal: boolean;
  tags: string[];
  entries: LorebookEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface PresetPromptBlock {
  identifier: string;
  name: string;
  role: 'system' | 'user' | 'assistant';
  content: string;
  enabled: boolean;
  marker?: boolean;
  injectionPosition: 0 | 1; // 0 = relative, 1 = in-chat @depth
  injectionDepth: number;
  zone: 'static_cache' | 'dynamic_tail';
}

export interface Preset {
  id: string;
  name: string;
  isActive: boolean;
  temperature: number;
  topP: number;
  maxTokens: number;
  prompts: PresetPromptBlock[];
  rawPresetJson: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface LegacyAssetInfo {
  sourceType: 'character' | 'preset' | 'lorebook';
  sourceName: string;
  deletedAt: string;
}

export interface RegexRule {
  id: string;
  name: string;
  findRegex: string;
  replaceString: string;
  enabled: boolean;
  placement: number[]; // 1 = user input, 2 = AI output
  markdownOnly: boolean; // true = display only
  promptOnly: boolean; // true = prompt send only
  scope: 'global' | 'preset' | 'character' | 'orphaned';
  targetId: string | null;
  legacyInfo?: LegacyAssetInfo | null;
  createdAt: string;
}

export interface ConflictWarning {
  id: string;
  category: 'memory' | 'status' | 'thinking' | 'cache' | 'script';
  severity: 'info' | 'warning';
  title: string;
  detail: string;
  sourceType: 'preset_block' | 'regex_rule' | 'script';
  sourceId: string; // presetId or regexId
  blockIdentifier?: string; // for preset_block
  sourceName: string;
}

export interface ChatSession {
  id: string;
  characterId: string;
  personaId: string | null;
  presetId: string | null;
  title: string;
  parentChatId: string | null;
  branchedFromMessageId: string | null;
  activeLorebookIds: string[];
  transportMode?: 'standard' | 'squash' | 'tool_buffer';
  createdAt: string;
  updatedAt: string;
}

export interface ChatMessage {
  id: string;
  chatId: string;
  role: 'user' | 'assistant' | 'system';
  swipes: string[];
  activeSwipe: number;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface AssembledPromptItem {
  role: 'system' | 'user' | 'assistant';
  content: string;
  source: string;
  zone: 'static_cache' | 'history' | 'dynamic_tail';
  estimatedTokens: number;
}

export interface Phase2Config {
  lorebook: {
    enableSemanticLayer: boolean;
    semanticThreshold: number; // 0.08 - 0.50
    semanticTopK: number;
    enableAiCurator: boolean;
    autoRetryCount: number; // 0 - 3
  };
  memory: {
    enabled: boolean;
    autoExtractAfterReply: boolean;
    slidingWindowMessages: number; // 0 = unlimited, default 12
    maxInjectedEvents: number;
    maxInjectedEntities: number;
  };
  status: {
    enabled: boolean;
    stripFromMainChat: boolean;
    keepRecentInPrompt: number; // 0 = strip all old, 2 = keep latest 2 messages' status blocks
    autoAnalyzeAfterReply: boolean;
    customExtractTags?: string[];
  };
  director: {
    enabled: boolean;
    autoUpdateClockAfterReply: boolean;
    autoUpdateOutlineAfterReply: boolean;
  };
  thinking: {
    mode: 'native' | 'custom_cot' | 'pre_turn_judge' | 'director_only';
    nativeEffort: 'low' | 'medium' | 'high';
    suppressNativeInCustomMode: boolean;
    customSuppressBodyJson?: string;
    customSteps: Array<{
      id: string;
      name: string;
      instruction: string;
      enabled: boolean;
    }>;
  };
  antiSlop: {
    enabled: boolean;
    staticPrompt: string; // User editable, can be emptied to disable static layer
    enableDynamicMonitor: boolean;
    dynamicWindowMessages: number;
    repeatThreshold: number;
    watchWords: string[];
  };
  userPreferences: {
    enabled: boolean;
    profileText: string;
  };
  webSearch: {
    enabled: boolean;
    provider: 'duckduckgo' | 'tavily';
    tavilyApiKey: string;
    autoSearchBeforeReply: boolean;
  };
  scripts: {
    globalDisabled: boolean; // One-click master mute switch (ideal for clean card authoring)
    autoExtractOnImport: boolean;
    showActionBar: boolean;
  };
}

export interface OutlineNode {
  id: string;
  title: string;
  description: string;
  status: 'pending' | 'active' | 'done' | 'diverged';
}

export interface LiveOutline6D {
  mainProgress: string;
  completedEvents: string;
  currentStage: string;
  nextStage: string;
  foreshadowing: string;
  plotDirection: string;
}

export interface WorldClockState {
  date: string;
  time: string;
  weather: string;
  location: string;
  presentCharacters: string[];
  locked: boolean;
}

export interface ChatDirectorState {
  chatId: string;
  liveOutline: LiveOutline6D;
  outline: OutlineNode[];
  pacing: 'slow' | 'normal' | 'fast' | 'climax';
  tone: string;
  povRule: string;
  shortTermGuidance: string;
  tempDirective: string;
  tempDirectiveOnce: boolean;
  worldClock: WorldClockState;
  pendingNudge: string;
  lastJudgeNote: string;
  updatedAt: string;
}

export interface StatusTemplate {
  id: string;
  name: string;
  description: string;
  mode: 'extract_from_chat' | 'independent_llm';
  tagPatterns: string[]; // e.g. ["status", "body_record", "status_bar"]
  linkedLorebookId: string | null;
  analysisPrompt: string;
  renderHtml: string; // Optional custom HTML/CSS template for sandboxed iframe
  enabled: boolean;
  scope?: 'global' | 'character' | 'preset' | 'orphaned';
  targetId?: string | null;
  legacyInfo?: LegacyAssetInfo | null;
  createdAt: string;
  updatedAt: string;
}

export interface StatusSnapshot {
  id: string;
  chatId: string;
  messageId: string | null;
  sortOrder: number;
  templateId: string | null;
  tabName: string;
  rawHtml: string;
  structuredData: Record<string, any> | null;
  createdAt: string;
}

export interface MemoryEvent {
  id: string;
  chatId: string;
  messageId: string | null;
  sortOrder: number;
  timeLabel: string;
  location: string;
  participants: string[];
  summary: string;
  foreshadowing: string;
  createdAt: string;
}

export interface MemoryEntity {
  id: string;
  chatId: string;
  category: 'character' | 'item' | 'location' | 'foreshadow' | 'other';
  name: string;
  attributes: Record<string, string>;
  knownBy?: string[];
  lastMessageId: string | null;
  updatedAt: string;
}

export type ScriptScope = 'global' | 'character' | 'preset' | 'orphaned';

export interface ScriptButtonItem {
  name: string;
  visible: boolean;
}

export interface ScriptItem {
  id: string;
  externalId: string; // Original TavernHelper script UUID (for dedup on rescan)
  name: string;
  info: string;
  content: string; // JS / ESM / HTML script source
  enabled: boolean;
  scope: ScriptScope;
  targetId: string | null; // characterId or presetId when scoped
  targetName?: string; // Hydrated display name
  legacyInfo?: LegacyAssetInfo | null;
  source: 'manual' | 'tavern_helper_import' | 'card_embedded' | 'preset_embedded';
  buttonsEnabled: boolean;
  buttons: ScriptButtonItem[];
  data: Record<string, any>;
  nativeOverlapHint?: string | null; // Non-blocking hint if overlapping native features (e.g. MVU)
  migrationCandidate?: {
    target: 'status_template' | 'plugin';
    reason: string;
  } | null;
  createdAt: string;
  updatedAt: string;
}

export type PluginSlot = 'floating_widget' | 'side_tab' | 'toolbar_button';

export type PluginPermission =
  | 'read_chat'
  | 'set_input'
  | 'send_message'
  | 'read_variables'
  | 'storage';

export interface PluginItem {
  id: string;
  manifestId: string;
  name: string;
  version: string;
  author: string;
  description: string;
  icon: string; // Emoji or short badge text
  enabled: boolean;
  slot: PluginSlot;
  scope?: 'global' | 'character' | 'preset' | 'orphaned';
  targetId?: string | null;
  legacyInfo?: LegacyAssetInfo | null;
  permissions: PluginPermission[];
  htmlContent: string;
  storageData: Record<string, any>;
  isBuiltin: boolean;
  createdAt: string;
  updatedAt: string;
}

export type AgentToolGroup = 'characters' | 'lorebooks' | 'presets' | 'regex' | 'settings' | 'scripts' | 'plugins';

export interface AgentProfile {
  id: string;
  name: string;
  icon: string;
  description: string;
  systemPrompt: string;
  enabledToolGroups: AgentToolGroup[];
  isBuiltin: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AgentSessionMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  actions?: Array<{
    id: string;
    tool: string;
    summary: string;
    args: Record<string, any>;
  }>;
  results?: Record<string, { actionId: string; tool: string; ok: boolean; message: string; data?: any }>;
  dismissedIds?: string[];
  createdAt?: string;
}

export interface AgentSession {
  id: string;
  title: string;
  profileId: string;
  modelTarget: 'assistant' | 'main';
  pinnedCharacterIds: string[];
  pinnedLorebookIds: string[];
  pinnedPresetIds: string[];
  messages: AgentSessionMessage[];
  createdAt: string;
  updatedAt: string;
}

export interface AssembledPromptResult {
  messages: AssembledPromptItem[];
  totalEstimatedTokens: number;
  staticTokens: number;
  historyTokens: number;
  dynamicTokens: number;
  triggeredLorebookEntries: Array<{
    lorebookName: string;
    uid: string;
    title: string;
    reason: 'constant' | 'keyword' | 'semantic' | 'ai_added';
    matchedKey?: string;
    score?: number;
  }>;
  curatorDroppedEntries?: Array<{
    lorebookName: string;
    uid: string;
    title: string;
  }>;
  curatorNote?: string;
}
