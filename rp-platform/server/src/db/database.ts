import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { v4 as uuidv4 } from 'uuid';
import type { ModelRouterConfig, Phase2Config, PresetPromptBlock } from '../types/models.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = path.resolve(__dirname, '../../../data');
export const AVATARS_DIR = path.join(DATA_DIR, 'avatars');
export const DB_PATH = path.join(DATA_DIR, 'rp.sqlite');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(AVATARS_DIR, { recursive: true });

export let db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS app_config (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS characters (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    avatar_path TEXT,
    description TEXT NOT NULL DEFAULT '',
    personality TEXT NOT NULL DEFAULT '',
    scenario TEXT NOT NULL DEFAULT '',
    first_mes TEXT NOT NULL DEFAULT '',
    alternate_greetings TEXT NOT NULL DEFAULT '[]',
    mes_example TEXT NOT NULL DEFAULT '',
    system_prompt TEXT NOT NULL DEFAULT '',
    post_history_instructions TEXT NOT NULL DEFAULT '',
    creator_notes TEXT NOT NULL DEFAULT '',
    tags TEXT NOT NULL DEFAULT '[]',
    spec_version TEXT NOT NULL DEFAULT 'v2',
    raw_card_json TEXT,
    linked_lorebook_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS personas (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    is_default INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS lorebooks (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    enabled_global INTEGER NOT NULL DEFAULT 0,
    entries TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS presets (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 0,
    temperature REAL NOT NULL DEFAULT 1.0,
    top_p REAL NOT NULL DEFAULT 0.95,
    max_tokens INTEGER NOT NULL DEFAULT 4096,
    prompts TEXT NOT NULL DEFAULT '[]',
    raw_preset_json TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS regex_rules (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    find_regex TEXT NOT NULL,
    replace_string TEXT NOT NULL DEFAULT '',
    enabled INTEGER NOT NULL DEFAULT 1,
    placement TEXT NOT NULL DEFAULT '[2]',
    markdown_only INTEGER NOT NULL DEFAULT 1,
    prompt_only INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS chats (
    id TEXT PRIMARY KEY,
    character_id TEXT NOT NULL,
    persona_id TEXT,
    preset_id TEXT,
    title TEXT NOT NULL,
    parent_chat_id TEXT,
    branched_from_message_id TEXT,
    active_lorebook_ids TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (character_id) REFERENCES characters(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY,
    chat_id TEXT NOT NULL,
    role TEXT NOT NULL,
    swipes TEXT NOT NULL DEFAULT '[]',
    active_swipe INTEGER NOT NULL DEFAULT 0,
    sort_order INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (chat_id) REFERENCES chats(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_messages_chat_order ON messages(chat_id, sort_order);

  CREATE TABLE IF NOT EXISTS memory_events (
    id TEXT PRIMARY KEY,
    chat_id TEXT NOT NULL,
    message_id TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    time_label TEXT NOT NULL DEFAULT '',
    location TEXT NOT NULL DEFAULT '',
    participants TEXT NOT NULL DEFAULT '[]',
    summary TEXT NOT NULL DEFAULT '',
    foreshadowing TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    FOREIGN KEY (chat_id) REFERENCES chats(id) ON DELETE CASCADE,
    FOREIGN KEY (message_id) REFERENCES messages(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_memory_events_chat ON memory_events(chat_id, sort_order);

  CREATE TABLE IF NOT EXISTS memory_entities (
    id TEXT PRIMARY KEY,
    chat_id TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'character',
    name TEXT NOT NULL,
    attributes TEXT NOT NULL DEFAULT '{}',
    last_message_id TEXT,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (chat_id) REFERENCES chats(id) ON DELETE CASCADE
  );

  CREATE UNIQUE INDEX IF NOT EXISTS idx_memory_entities_unique ON memory_entities(chat_id, category, name);

  CREATE TABLE IF NOT EXISTS memory_entity_snapshots (
    id TEXT PRIMARY KEY,
    chat_id TEXT NOT NULL,
    message_id TEXT NOT NULL,
    sort_order INTEGER NOT NULL,
    entities_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (chat_id) REFERENCES chats(id) ON DELETE CASCADE,
    FOREIGN KEY (message_id) REFERENCES messages(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_memory_snapshots_chat ON memory_entity_snapshots(chat_id, sort_order);

  CREATE TABLE IF NOT EXISTS status_templates (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    mode TEXT NOT NULL DEFAULT 'independent_llm',
    tag_patterns TEXT NOT NULL DEFAULT '[]',
    linked_lorebook_id TEXT,
    analysis_prompt TEXT NOT NULL DEFAULT '',
    render_html TEXT NOT NULL DEFAULT '',
    enabled INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS status_snapshots (
    id TEXT PRIMARY KEY,
    chat_id TEXT NOT NULL,
    message_id TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    template_id TEXT,
    tab_name TEXT NOT NULL,
    raw_html TEXT NOT NULL DEFAULT '',
    structured_data TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY (chat_id) REFERENCES chats(id) ON DELETE CASCADE,
    FOREIGN KEY (message_id) REFERENCES messages(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_status_snapshots_chat ON status_snapshots(chat_id, sort_order);

  CREATE TABLE IF NOT EXISTS chat_director_state (
    chat_id TEXT PRIMARY KEY,
    outline TEXT NOT NULL DEFAULT '[]',
    pacing TEXT NOT NULL DEFAULT 'normal',
    tone TEXT NOT NULL DEFAULT '',
    pov_rule TEXT NOT NULL DEFAULT '',
    temp_directive TEXT NOT NULL DEFAULT '',
    temp_directive_once INTEGER NOT NULL DEFAULT 1,
    world_clock TEXT NOT NULL DEFAULT '{}',
    pending_nudge TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL,
    FOREIGN KEY (chat_id) REFERENCES chats(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS chat_variables (
    id TEXT PRIMARY KEY,
    chat_id TEXT NOT NULL,
    message_id TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    stat_data TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    FOREIGN KEY (chat_id) REFERENCES chats(id) ON DELETE CASCADE,
    FOREIGN KEY (message_id) REFERENCES messages(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_chat_variables_chat ON chat_variables(chat_id, sort_order);

  CREATE TABLE IF NOT EXISTS scripts (
    id TEXT PRIMARY KEY,
    external_id TEXT NOT NULL DEFAULT '',
    name TEXT NOT NULL,
    info TEXT NOT NULL DEFAULT '',
    content TEXT NOT NULL DEFAULT '',
    enabled INTEGER NOT NULL DEFAULT 1,
    scope TEXT NOT NULL DEFAULT 'global',
    target_id TEXT,
    source TEXT NOT NULL DEFAULT 'manual',
    buttons_enabled INTEGER NOT NULL DEFAULT 0,
    buttons TEXT NOT NULL DEFAULT '[]',
    data TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_scripts_scope_target ON scripts(scope, target_id);

  CREATE TABLE IF NOT EXISTS plugins (
    id TEXT PRIMARY KEY,
    manifest_id TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    version TEXT NOT NULL DEFAULT '1.0.0',
    author TEXT NOT NULL DEFAULT 'Community',
    description TEXT NOT NULL DEFAULT '',
    icon TEXT NOT NULL DEFAULT '🧩',
    enabled INTEGER NOT NULL DEFAULT 1,
    slot TEXT NOT NULL DEFAULT 'floating_widget',
    permissions TEXT NOT NULL DEFAULT '[]',
    html_content TEXT NOT NULL DEFAULT '',
    storage_data TEXT NOT NULL DEFAULT '{}',
    is_builtin INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS agent_profiles (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    icon TEXT NOT NULL DEFAULT '🛠️',
    description TEXT NOT NULL DEFAULT '',
    system_prompt TEXT NOT NULL DEFAULT '',
    enabled_tool_groups TEXT NOT NULL DEFAULT '["characters","lorebooks","regex","settings","scripts","plugins"]',
    is_builtin INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS agent_sessions (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL DEFAULT '新管家会话',
    profile_id TEXT NOT NULL DEFAULT 'builtin-general',
    model_target TEXT NOT NULL DEFAULT 'assistant',
    pinned_character_ids TEXT NOT NULL DEFAULT '[]',
    pinned_lorebook_ids TEXT NOT NULL DEFAULT '[]',
    messages_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`);

// Safe incremental migrations for existing SQLite databases
function ensureColumn(table: string, column: string, definition: string) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

export function runDatabaseMigrations() {
  ensureColumn('characters', 'linked_lorebook_ids', "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn('characters', 'card_meta', "TEXT NOT NULL DEFAULT '{}'");
  ensureColumn('personas', 'linked_lorebook_ids', "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn('chats', 'transport_mode', "TEXT NOT NULL DEFAULT 'standard'");
  ensureColumn('scripts', 'legacy_info', 'TEXT');
  ensureColumn('regex_rules', 'legacy_info', 'TEXT');
  ensureColumn('status_templates', 'legacy_info', 'TEXT');
  ensureColumn('plugins', 'legacy_info', 'TEXT');
  ensureColumn('lorebooks', 'tags', "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn('regex_rules', 'scope', "TEXT NOT NULL DEFAULT 'global'");
  ensureColumn('regex_rules', 'target_id', 'TEXT');
  ensureColumn('chat_director_state', 'live_outline', "TEXT NOT NULL DEFAULT '{}'");
  ensureColumn('chat_director_state', 'short_term_guidance', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('chat_director_state', 'last_judge_note', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('characters', 'anti_slop_whitelist', "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn('agent_sessions', 'pinned_preset_ids', "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn('memory_entities', 'known_by', "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn('status_templates', 'scope', "TEXT NOT NULL DEFAULT 'global'");
  ensureColumn('status_templates', 'target_id', 'TEXT');
  ensureColumn('plugins', 'scope', "TEXT NOT NULL DEFAULT 'global'");
  ensureColumn('plugins', 'target_id', 'TEXT');
}

runDatabaseMigrations();

/**
 * Safely hot-replaces `rp.sqlite` from a backup buffer:
 * 1. Validates SQLite header magic bytes
 * 2. Flushes WAL and writes a safety copy (`rp.sqlite.pre-restore.bak`)
 * 3. Closes current handle, removes stale `-wal`/`-shm`, writes new DB, reopens live ESM `db` binding & runs migrations
 * 4. Rolls back automatically if opening or migrating the restored file fails
 */
export function replaceDatabaseFileAndReopen(newSqliteBuffer: Buffer): void {
  const magic = newSqliteBuffer.subarray(0, 16).toString('utf8');
  if (magic !== 'SQLite format 3\0') {
    throw new Error('压缩包中的 rp.sqlite 不是有效的 SQLite 数据库文件');
  }

  try {
    db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  } catch {
    // ignore
  }

  const safetyBak = path.join(DATA_DIR, 'rp.sqlite.pre-restore.bak');
  try {
    if (fs.existsSync(DB_PATH)) fs.copyFileSync(DB_PATH, safetyBak);
  } catch {
    // ignore
  }

  db.close();

  try {
    for (const suffix of ['-wal', '-shm']) {
      const p = DB_PATH + suffix;
      if (fs.existsSync(p)) fs.unlinkSync(p);
    }
    fs.writeFileSync(DB_PATH, newSqliteBuffer);
    db = new DatabaseSync(DB_PATH);
    db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
    runDatabaseMigrations();
    seedDefaults();
  } catch (err) {
    // Roll back to pre-restore safety backup so the server stays healthy
    try {
      try {
        db.close();
      } catch {
        // ignore
      }
      if (fs.existsSync(safetyBak)) fs.copyFileSync(safetyBak, DB_PATH);
      db = new DatabaseSync(DB_PATH);
      db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
      runDatabaseMigrations();
    } catch {
      // ignore
    }
    throw err;
  }
}

export function seedDefaults(): void {
  const now = new Date().toISOString();

  // Default Model Router config
  const routerRow = db.prepare('SELECT value FROM app_config WHERE key = ?').get('model_router') as { value: string } | undefined;
  if (!routerRow) {
    const defaultRouter: ModelRouterConfig = {
      endpoints: [
        {
          id: 'default-gemini-pro',
          name: 'Gemini 主力模型（请填写 API Key）',
          provider: 'gemini',
          baseUrl: 'https://generativelanguage.googleapis.com',
          apiKey: '',
          model: 'gemini-2.5-pro',
          temperature: 1.0,
          topP: 0.95,
          maxTokens: 4096,
          contextLimit: 128000,
        },
        {
          id: 'default-gemini-flash',
          name: 'Gemini 副手模型（Flash）',
          provider: 'gemini',
          baseUrl: 'https://generativelanguage.googleapis.com',
          apiKey: '',
          model: 'gemini-2.5-flash',
          temperature: 0.3,
          topP: 0.95,
          maxTokens: 2048,
          contextLimit: 128000,
        },
      ],
      mainEndpointId: 'default-gemini-pro',
      assistantEndpointId: 'default-gemini-flash',
      taskOverrides: {
        lorebookCurator: null,
        lorebookCatalog: null,
        memoryLedger: null,
        entityUpdate: null,
        statusAnalysis: null,
      },
    };
    db.prepare('INSERT INTO app_config (key, value) VALUES (?, ?)').run('model_router', JSON.stringify(defaultRouter));
  }

  // Default Persona
  const personaCount = (db.prepare('SELECT COUNT(*) as c FROM personas').get() as { c: number }).c;
  if (personaCount === 0) {
    db.prepare('INSERT INTO personas (id, name, description, is_default, created_at) VALUES (?, ?, ?, 1, ?)').run(
      uuidv4(),
      '旅人',
      '一位正在探索这个世界的普通冒险者。',
      now
    );
  }

  // Default Preset
  const presetCount = (db.prepare('SELECT COUNT(*) as c FROM presets').get() as { c: number }).c;
  if (presetCount === 0) {
    const defaultBlocks: PresetPromptBlock[] = [
      {
        identifier: 'main',
        name: '基础扮演指令（静态缓存区）',
        role: 'system',
        content:
          '你正在进行沉浸式角色扮演。请严格贴合 {{char}} 的性格、背景与语言风格，自然推进剧情。不要替 {{user}} 决定行动、对话或内心想法。',
        enabled: true,
        injectionPosition: 0,
        injectionDepth: 0,
        zone: 'static_cache',
      },
      {
        identifier: 'worldInfoBefore',
        name: '世界书（角色设定前）',
        role: 'system',
        content: '',
        enabled: true,
        marker: true,
        injectionPosition: 0,
        injectionDepth: 0,
        zone: 'static_cache',
      },
      {
        identifier: 'charDescription',
        name: '角色设定（Description / Personality）',
        role: 'system',
        content: '',
        enabled: true,
        marker: true,
        injectionPosition: 0,
        injectionDepth: 0,
        zone: 'static_cache',
      },
      {
        identifier: 'personaDescription',
        name: '用户人设（Persona）',
        role: 'system',
        content: '',
        enabled: true,
        marker: true,
        injectionPosition: 0,
        injectionDepth: 0,
        zone: 'static_cache',
      },
      {
        identifier: 'dialogueExamples',
        name: '对话示例（mes_example）',
        role: 'system',
        content: '',
        enabled: true,
        marker: true,
        injectionPosition: 0,
        injectionDepth: 0,
        zone: 'static_cache',
      },
      {
        identifier: 'chatHistory',
        name: '聊天历史记录',
        role: 'system',
        content: '',
        enabled: true,
        marker: true,
        injectionPosition: 0,
        injectionDepth: 0,
        zone: 'dynamic_tail',
      },
      {
        identifier: 'worldInfoAfter',
        name: '世界书（动态注入区）',
        role: 'system',
        content: '',
        enabled: true,
        marker: true,
        injectionPosition: 0,
        injectionDepth: 0,
        zone: 'dynamic_tail',
      },
      {
        identifier: 'post_history_reminder',
        name: '尾部轻提醒（动态区）',
        role: 'system',
        content: '保持自然流畅的中文叙事，避免过度重复相同的修饰词，紧扣当前场景推进。',
        enabled: true,
        injectionPosition: 1,
        injectionDepth: 1,
        zone: 'dynamic_tail',
      },
    ];
    db.prepare(
      'INSERT INTO presets (id, name, is_active, temperature, top_p, max_tokens, prompts, raw_preset_json, created_at, updated_at) VALUES (?, ?, 1, 1.0, 0.95, 4096, ?, NULL, ?, ?)'
    ).run(uuidv4(), 'AetherRP 默认轻量预设（缓存友好）', JSON.stringify(defaultBlocks), now, now);
  }
  // Default Status Template (open & customizable example)
  const statusTplCount = (db.prepare('SELECT COUNT(*) as c FROM status_templates').get() as { c: number }).c;
  if (statusTplCount === 0) {
    db.prepare(
      `INSERT INTO status_templates (
        id, name, description, mode, tag_patterns, linked_lorebook_id, analysis_prompt, render_html, enabled, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, NULL, ?, '', 1, ?, ?)`
    ).run(
      'default-scene-status',
      '通用场景与角色状态',
      '独立由副手模型分析当前时间、地点、角色情绪、穿着与好感变化（可随时编辑或绑定世界书规则）',
      'independent_llm',
      JSON.stringify(['status', 'status_bar', 'body_record', 'state']),
      '分析最新剧情，输出当前场景与主要角色的状态 JSON：{"时间":"","地点":"","氛围":"","主要角色状态":[{"姓名":"","情绪":"","好感或态度":"","当前动作或穿着":""}]}',
      now,
      now
    );
  }
}

export function getModelRouterConfig(): ModelRouterConfig {
  const row = db.prepare('SELECT value FROM app_config WHERE key = ?').get('model_router') as { value: string };
  return JSON.parse(row.value) as ModelRouterConfig;
}

export function saveModelRouterConfig(config: ModelRouterConfig): void {
  db.prepare('INSERT OR REPLACE INTO app_config (key, value) VALUES (?, ?)').run(
    'model_router',
    JSON.stringify(config)
  );
}

const DEFAULT_PHASE2_CONFIG: Phase2Config = {
  lorebook: {
    enableSemanticLayer: true,
    semanticThreshold: 0.14,
    semanticTopK: 4,
    enableAiCurator: false,
    autoRetryCount: 2,
  },
  memory: {
    enabled: true,
    autoExtractAfterReply: false, // User can toggle ON anytime in Memory Panel
    slidingWindowMessages: 16,
    maxInjectedEvents: 20,
    maxInjectedEntities: 10,
  },
  status: {
    enabled: true,
    stripFromMainChat: true,
    keepRecentInPrompt: 2,
    autoAnalyzeAfterReply: false,
    customExtractTags: [],
  },
  director: {
    enabled: true,
    autoUpdateClockAfterReply: false,
    autoUpdateOutlineAfterReply: false,
  },
  thinking: {
    mode: 'native',
    nativeEffort: 'medium',
    suppressNativeInCustomMode: false,
    customSuppressBodyJson: '',
    customSteps: [
      {
        id: 'step_clock',
        name: '时间与场景锚点核对',
        instruction: '确认当前时间、天气、地点与在场人物，确保角色行为与物理空间严格连贯，不发生瞬移或时间错乱。',
        enabled: true,
      },
      {
        id: 'step_omniscience',
        name: '防全知与角色动机校验',
        instruction: '严格区分角色已知信息与未知秘密，禁止角色隔空读心；一切反应必须符合角色性格与当前情绪。',
        enabled: true,
      },
      {
        id: 'step_plot',
        name: '大纲节奏与伏笔推进',
        instruction: '结合当前剧情大纲与导演推进指导，自然推进互动，不替用户决定行动与台词。',
        enabled: true,
      },
      {
        id: 'step_style',
        name: '文风与反刻板自检',
        instruction: '保持自然活人感对话与具体细节描写，避免滥用陈词滥调与机械重复的副词。',
        enabled: true,
      },
    ],
  },
  antiSlop: {
    enabled: true,
    staticPrompt:
      '【文风自然度要求】请使用自然、克制、有画面感的中文叙事：用具体动作与对白展现情绪，避免堆砌抽象比喻和翻译腔；禁止反复使用“极其”“一丝”“仿佛”“微微”“不由得”“空气仿佛凝固”“嘴角勾起一抹弧度”等套路化修饰。',
    enableDynamicMonitor: true,
    dynamicWindowMessages: 5,
    repeatThreshold: 3,
    watchWords: [
      '极其',
      '一丝',
      '仿佛',
      '微微',
      '不由得',
      '忍不住',
      '空气',
      '嘴角',
      '眼底',
      '喉结',
      '指节',
      '深吸一口气',
      '意味深长',
      '不可思议',
    ],
  },
  userPreferences: {
    enabled: false,
    profileText: '',
  },
  webSearch: {
    enabled: true,
    provider: 'duckduckgo',
    tavilyApiKey: '',
    autoSearchBeforeReply: false,
  },
  scripts: {
    globalDisabled: false,
    autoExtractOnImport: true,
    showActionBar: true,
  },
};

export function getPhase2Config(): Phase2Config {
  const row = db.prepare('SELECT value FROM app_config WHERE key = ?').get('phase2_config') as { value: string } | undefined;
  if (!row) return DEFAULT_PHASE2_CONFIG;
  try {
    const parsed = JSON.parse(row.value);
    return {
      lorebook: {
        ...DEFAULT_PHASE2_CONFIG.lorebook,
        ...(parsed.lorebook || {}),
      },
      memory: {
        ...DEFAULT_PHASE2_CONFIG.memory,
        ...(parsed.memory || {}),
      },
      status: {
        ...DEFAULT_PHASE2_CONFIG.status,
        ...(parsed.status || {}),
      },
      director: {
        ...DEFAULT_PHASE2_CONFIG.director,
        ...(parsed.director || {}),
      },
      thinking: {
        ...DEFAULT_PHASE2_CONFIG.thinking,
        ...(parsed.thinking || {}),
        customSteps: Array.isArray(parsed.thinking?.customSteps)
          ? parsed.thinking.customSteps
          : DEFAULT_PHASE2_CONFIG.thinking.customSteps,
      },
      antiSlop: {
        ...DEFAULT_PHASE2_CONFIG.antiSlop,
        ...(parsed.antiSlop || {}),
        watchWords: Array.isArray(parsed.antiSlop?.watchWords)
          ? parsed.antiSlop.watchWords
          : DEFAULT_PHASE2_CONFIG.antiSlop.watchWords,
      },
      userPreferences: {
        ...DEFAULT_PHASE2_CONFIG.userPreferences,
        ...(parsed.userPreferences || {}),
      },
      webSearch: {
        ...DEFAULT_PHASE2_CONFIG.webSearch,
        ...(parsed.webSearch || {}),
      },
      scripts: {
        ...DEFAULT_PHASE2_CONFIG.scripts,
        ...(parsed.scripts || {}),
      },
    };
  } catch {
    return DEFAULT_PHASE2_CONFIG;
  }
}

export function savePhase2Config(config: Phase2Config): void {
  db.prepare('INSERT OR REPLACE INTO app_config (key, value) VALUES (?, ?)').run(
    'phase2_config',
    JSON.stringify(config)
  );
}

seedDefaults();
