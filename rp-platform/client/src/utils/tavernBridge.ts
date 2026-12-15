import type { ChatMessage, Preset } from '../types';

export interface TavernBridgePresetData {
  id: string;
  name: string;
  settings: {
    temperature: number;
    top_p: number;
    max_tokens: number;
    should_stream: boolean;
  };
  prompts: Array<{
    id: string;
    identifier: string;
    name: string;
    role: string;
    content: string;
    enabled: boolean;
    marker?: boolean;
    injection_position: number;
    injection_depth: number;
  }>;
  extensions: {
    regex_scripts: any[];
  };
}

export function formatPresetForTavernBridge(preset?: Preset | null): TavernBridgePresetData | null {
  if (!preset) return null;
  return {
    id: preset.id,
    name: preset.name,
    settings: {
      temperature: preset.temperature,
      top_p: preset.topP,
      max_tokens: preset.maxTokens,
      should_stream: true,
    },
    prompts: (preset.prompts || []).map((b) => ({
      id: b.identifier,
      identifier: b.identifier,
      name: b.name,
      role: b.role,
      content: b.content,
      enabled: Boolean(b.enabled),
      marker: Boolean(b.marker),
      injection_position: b.injectionPosition ?? 0,
      injection_depth: b.injectionDepth ?? 4,
    })),
    extensions: {
      regex_scripts: [],
    },
  };
}

export interface TavernBridgeMessageItem {
  id?: string;
  message_id: number;
  role: string;
  name: string;
  is_user: boolean;
  message: string;
  swipes: string[];
  swipe_id: number;
  data: { stat_data: Record<string, any> };
}

export function formatMessagesForTavernBridge(
  messages: ChatMessage[],
  characterName: string,
  userName: string,
  statData: Record<string, any>
): TavernBridgeMessageItem[] {
  if (!messages || messages.length === 0) {
    return [
      {
        message_id: 0,
        role: 'assistant',
        name: characterName || 'Character',
        is_user: false,
        message: '',
        swipes: [''],
        swipe_id: 0,
        data: { stat_data: statData || {} },
      },
    ];
  }
  return messages.map((m, idx) => ({
    id: m.id,
    message_id: idx,
    role: m.role,
    name: m.role === 'user' ? userName || 'User' : characterName || 'Character',
    is_user: m.role === 'user',
    message: m.swipes[m.activeSwipe] ?? '',
    swipes: Array.isArray(m.swipes) ? m.swipes : [m.swipes[m.activeSwipe] ?? ''],
    swipe_id: Number(m.activeSwipe || 0),
    data: idx === messages.length - 1 ? { stat_data: statData || {} } : { stat_data: {} },
  }));
}

/**
 * Generates the unified TavernHelper / MVU / SillyTavern compatibility shim script
 * injected into both SandboxedHtmlFrame (interactive card UIs & status bars)
 * and ScriptHost (background TavernHelper scripts).
 */
export function buildTavernBridgeHeadScript(params: {
  origin: string;
  chatId?: string;
  characterName?: string;
  userName?: string;
  statusData?: Record<string, any> | null;
  statData?: Record<string, any> | null;
  messages?: TavernBridgeMessageItem[];
  currentMessageIndex?: number;
  scriptId?: string;
  scriptName?: string;
  scriptData?: Record<string, any>;
  worldbookMeta?: { primary: string | null; additional: string[]; chatBookName: string | null };
  presetMeta?: { name: string; temperature: number; topP: number; maxTokens: number } | null;
  presetData?: TavernBridgePresetData | null;
  presetNames?: string[];
}): string {
  const {
    origin,
    chatId = '',
    characterName = 'Character',
    userName = 'User',
    statusData = {},
    statData = {},
    messages = [],
    currentMessageIndex,
    scriptId = '',
    scriptName = '',
    scriptData = {},
    worldbookMeta = { primary: null, additional: [], chatBookName: null },
    presetMeta = null,
    presetData = null,
    presetNames = [],
  } = params;

  const effectivePresetData: TavernBridgePresetData = presetData || {
    id: '',
    name: presetMeta?.name || '',
    settings: {
      temperature: presetMeta?.temperature ?? 1,
      top_p: presetMeta?.topP ?? 0.95,
      max_tokens: presetMeta?.maxTokens ?? 4096,
      should_stream: true,
    },
    prompts: [],
    extensions: { regex_scripts: [] },
  };
  const effectivePresetNames = presetNames.length > 0 ? presetNames : (effectivePresetData.name ? [effectivePresetData.name] : []);

  const safeJson = (val: any) => JSON.stringify(val ?? {}).replace(/<\/script>/gi, '<\\/script>').replace(/</g, '\\u003c');
  const effectiveMsgIdx =
    typeof currentMessageIndex === 'number' ? currentMessageIndex : Math.max(0, messages.length - 1);

  return `<script src="${origin}/vendor/jquery.min.js"></script>
<script src="${origin}/vendor/lodash.min.js"></script>
<script>
(function(){
  var CHAT_ID = ${safeJson(chatId)};
  var CHAR_NAME = ${safeJson(characterName)};
  var USER_NAME = ${safeJson(userName)};
  var SCRIPT_ID = ${safeJson(scriptId)};
  var SCRIPT_NAME = ${safeJson(scriptName)};
  var __scriptData = ${safeJson(scriptData)};
  var __messages = ${safeJson(messages)};
  var __currentMsgId = ${effectiveMsgIdx};
  var __vars = { stat_data: ${safeJson(statData || {})} };
  var __wbMeta = ${safeJson(worldbookMeta)};
  var __preset = ${safeJson(effectivePresetData)};
  var __presetNames = ${safeJson(effectivePresetNames)};
  var __listeners = new Map();
  var __rpcPending = new Map();
  var __rpcSeq = 0;

  function rpcCall(action, payload) {
    return new Promise(function(resolve, reject) {
      var reqId = 'th_rpc_' + (++__rpcSeq) + '_' + Date.now();
      var timer = setTimeout(function() {
        if (__rpcPending.has(reqId)) {
          __rpcPending.delete(reqId);
          reject(new Error('TavernHelper RPC timeout: ' + action));
        }
      }, 60000);
      __rpcPending.set(reqId, { resolve: resolve, reject: reject, timer: timer });
      post('aether:th-rpc', { reqId: reqId, action: action, payload: payload || {} });
    });
  }

  window.AETHER_STATUS_DATA = ${safeJson(statusData || {})};
  window.AETHER_STAT_DATA = __vars.stat_data;

  function clone(obj) {
    try { return JSON.parse(JSON.stringify(obj)); } catch { return obj; }
  }

  function deepMerge(target, patch) {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return patch;
    var out = (target && typeof target === 'object' && !Array.isArray(target)) ? Object.assign({}, target) : {};
    Object.keys(patch).forEach(function(k) {
      var pv = patch[k];
      if (pv && typeof pv === 'object' && !Array.isArray(pv) && out[k] && typeof out[k] === 'object' && !Array.isArray(out[k])) {
        out[k] = deepMerge(out[k], pv);
      } else {
        out[k] = clone(pv);
      }
    });
    return out;
  }

  function post(type, payload) {
    try {
      window.parent.postMessage(Object.assign({ type: type, chatId: CHAT_ID, scriptId: SCRIPT_ID, scriptName: SCRIPT_NAME }, payload || {}), '*');
    } catch {}
  }

  if (SCRIPT_ID) {
    ['log', 'warn', 'error'].forEach(function(lvl) {
      var orig = console[lvl].bind(console);
      console[lvl] = function() {
        orig.apply(console, arguments);
        try {
          var text = Array.prototype.slice.call(arguments).map(function(a) {
            return typeof a === 'object' ? JSON.stringify(a) : String(a);
          }).join(' ');
          post('aether-script-log', { level: lvl, text: text.slice(0, 400) });
        } catch {}
      };
    });
    window.addEventListener('error', function(e) {
      post('aether-script-log', { level: 'error', text: String(e.message || 'Script error').slice(0, 400) });
    });
  }

  // --- Event Bus ---
  function eventOn(name, fn) {
    if (!name || typeof fn !== 'function') return { stop: function(){} };
    if (!__listeners.has(name)) __listeners.set(name, new Set());
    __listeners.get(name).add(fn);
    return { stop: function() { var s = __listeners.get(name); if (s) s.delete(fn); } };
  }
  function eventOnce(name, fn) {
    var wrapped = function() {
      var s = __listeners.get(name);
      if (s) s.delete(wrapped);
      return fn.apply(null, arguments);
    };
    return eventOn(name, wrapped);
  }
  function eventEmit(name) {
    var s = __listeners.get(name);
    if (!s) return;
    var args = Array.prototype.slice.call(arguments, 1);
    Array.from(s).forEach(function(fn) {
      try { fn.apply(null, args); } catch (err) { console.error(err); }
    });
  }
  function eventRemoveListener(name, fn) {
    var s = __listeners.get(name);
    if (s) s.delete(fn);
  }

  var MVU_EVENTS = {
    VARIABLE_UPDATE_STARTED: 'mag_variable_update_started',
    VARIABLE_UPDATE_ENDED: 'mag_variable_update_ended',
    SINGLE_VARIABLE_UPDATED: 'mag_single_variable_updated',
    VARIABLE_INITIALIZED: 'mag_variable_initialized',
  };

  function syncVarsToHost() {
    window.AETHER_STAT_DATA = __vars.stat_data || {};
    if (__messages.length > 0) {
      __messages[__messages.length - 1].data = { stat_data: clone(__vars.stat_data || {}) };
    }
    post('aether:th-save-variables', { statData: clone(__vars.stat_data || {}) });
    eventEmit(MVU_EVENTS.VARIABLE_UPDATE_ENDED, clone(__vars));
  }

  // --- Tier 1: Variables & MVU ---
  function getVariables() {
    return clone(__vars);
  }
  function replaceVariables(next) {
    if (next && typeof next === 'object') {
      if (next.stat_data !== undefined) {
        __vars = clone(next);
      } else {
        __vars = Object.assign({}, __vars, { stat_data: clone(next) });
      }
      syncVarsToHost();
    }
    return clone(__vars);
  }
  function insertOrAssignVariables(patch) {
    if (patch && typeof patch === 'object') {
      __vars = deepMerge(__vars, patch);
      syncVarsToHost();
    }
    return clone(__vars);
  }
  async function updateVariablesWith(updater) {
    if (typeof updater !== 'function') return clone(__vars);
    var draft = clone(__vars);
    eventEmit(MVU_EVENTS.VARIABLE_UPDATE_STARTED, draft);
    var ret = await updater(draft);
    __vars = (ret && typeof ret === 'object') ? clone(ret) : draft;
    syncVarsToHost();
    return clone(__vars);
  }

  // --- Tier 2: Messages & Slash Commands ---
  function getChatMessages(range) {
    if (range === -1 || range === '-1') return clone(__messages.slice(-1));
    if (typeof range === 'number' || (typeof range === 'string' && /^-?\d+$/.test(range.trim()))) {
      var n = Number(range);
      var idx = n < 0 ? __messages.length + n : n;
      return __messages[idx] ? [clone(__messages[idx])] : [];
    }
    if (typeof range === 'string' && /^\d+-\d+$/.test(range.trim())) {
      var parts = range.trim().split('-').map(Number);
      return clone(__messages.slice(parts[0], parts[1] + 1));
    }
    return clone(__messages);
  }
  function getLastMessageId() {
    return Math.max(0, __messages.length - 1);
  }
  function getCurrentMessageId() {
    return __currentMsgId;
  }
  async function setChatMessages(updates) {
    if (!Array.isArray(updates) || updates.length === 0) return;
    updates.forEach(function(u) {
      if (typeof u.message_id === 'number' && __messages[u.message_id]) {
        if (typeof u.swipe_id === 'number') __messages[u.message_id].swipe_id = u.swipe_id;
        if (typeof u.message === 'string') __messages[u.message_id].message = u.message;
        if (u.data && u.data.stat_data) {
          __vars.stat_data = clone(u.data.stat_data);
          __messages[u.message_id].data = { stat_data: clone(u.data.stat_data) };
        }
      }
    });
    post('aether:th-set-messages', { updates: clone(updates) });
  }
  async function setChatMessage(content, messageId, options) {
    var msgId = typeof messageId === 'number' ? messageId : Number(messageId || 0);
    var opt = options && typeof options === 'object' ? options : {};
    var payload = { message_id: msgId };
    if (typeof content === 'string') payload.message = content;
    if (typeof opt.swipe_id === 'number') payload.swipe_id = opt.swipe_id;
    return setChatMessages([payload]);
  }

  window.aetherSend = function(text) {
    post('aether:send', { text: String(text || '') });
  };

  async function triggerSlash(cmd) {
    var s = String(cmd || '').trim();
    if (!s) return '';
    post('aether:th-slash', { command: s });
    return '';
  }

  function getButtonEvent(btnName) { return 'button:' + String(btnName || ''); }
  function substitudeMacros(str) {
    return String(str || '')
      .replace(/\{\{char\}\}/gi, CHAR_NAME)
      .replace(/\{\{user\}\}/gi, USER_NAME);
  }

  // TavernHelper utility wrapper used by many status cards like 深渊协奏曲: $(errorCatched(init))
  function errorCatched(fn) {
    if (typeof fn !== 'function') return function() {};
    return function() {
      try {
        var r = fn.apply(this, arguments);
        if (r && typeof r.catch === 'function') {
          r.catch(function(err) { console.error('[errorCatched]', err); });
        }
        return r;
      } catch (err) {
        console.error('[errorCatched]', err);
      }
    };
  }
  window.errorCatched = errorCatched;

  // TavernHelper utility: await waitGlobalInitialized('Mvu')
  function waitGlobalInitialized(name) {
    if (!name || typeof window[name] !== 'undefined') {
      return Promise.resolve(name ? window[name] : true);
    }
    return new Promise(function(resolve) {
      var tries = 0;
      var timer = setInterval(function() {
        if (typeof window[name] !== 'undefined' || ++tries > 40) {
          clearInterval(timer);
          resolve(window[name]);
        }
      }, 50);
    });
  }
  window.waitGlobalInitialized = waitGlobalInitialized;

  // Lightweight fallback Zod proxy if a card's mvu_zod script expects global window.z (supports Zod v3 & v4 methods like .prefault(), .meta(), etc.)
  if (typeof window.z === 'undefined') {
    var makeZodStub = function() {
      var proxy;
      var base = {
        parse: function(v) { return v; },
        safeParse: function(v) { return { success: true, data: v }; },
        parseAsync: async function(v) { return v; },
        safeParseAsync: async function(v) { return { success: true, data: v }; },
      };
      proxy = new Proxy(base, {
        get: function(target, prop) {
          if (prop in target) return target[prop];
          if (prop === 'then' || typeof prop === 'symbol') return undefined;
          return function() { return proxy; };
        },
      });
      return proxy;
    };
    var makeZodNamespace = function() {
      var fn = function() { return makeZodStub(); };
      var nsProxy = new Proxy(fn, {
        get: function(target, prop) {
          if (prop === '__esModule') return true;
          if (prop === 'prototype' || prop === Symbol.hasInstance) return target[prop];
          if (typeof prop === 'symbol') return undefined;
          return nsProxy;
        },
      });
      return nsProxy;
    };
    window.z = makeZodNamespace();
  }

  window.toastr = {
    info: function(m) { post('aether-script-toast', { level: 'toast', text: String(m || '') }); },
    success: function(m) { post('aether-script-toast', { level: 'toast', text: String(m || '') }); },
    warning: function(m) { post('aether-script-toast', { level: 'warn', text: String(m || '') }); },
    error: function(m) { post('aether-script-toast', { level: 'error', text: String(m || '') }); },
  };

  window.Mvu = {
    events: MVU_EVENTS,
    getMvuData: function() { return { stat_data: clone(__vars.stat_data || {}) }; },
    setMvuData: function(data) { return replaceVariables(data); },
  };

  // --- Tier 3: Worldbooks, Presets & Local AI Generation ---
  function getCharWorldbookNames() {
    return {
      primary: __wbMeta.primary || null,
      additional: Array.isArray(__wbMeta.additional) ? __wbMeta.additional.slice() : [],
    };
  }
  function getChatWorldbookName() {
    return __wbMeta.chatBookName || null;
  }
  async function getOrCreateChatWorldbook(target, name) {
    var res = await rpcCall('getOrCreateChatWorldbook', { target: target, name: name });
    if (res && res.name) __wbMeta.chatBookName = res.name;
    return (res && res.name) || '';
  }
  async function getWorldbook(name) {
    var res = await rpcCall('getWorldbook', { name: name });
    return Array.isArray(res && res.entries) ? res.entries : [];
  }
  async function replaceWorldbook(name, entries) {
    await rpcCall('replaceWorldbook', { name: name, entries: entries });
    return true;
  }
  async function updateWorldbookWith(name, updater) {
    if (typeof updater !== 'function') return [];
    var current = await getWorldbook(name);
    var draft = clone(current);
    var ret = await updater(draft);
    var next = Array.isArray(ret) ? ret : draft;
    await replaceWorldbook(name, next);
    return clone(next);
  }
  async function createWorldbookEntries(name, newEntries) {
    return updateWorldbookWith(name, function(list) {
      return list.concat(Array.isArray(newEntries) ? newEntries : []);
    });
  }
  var __presetRpcInFlight = 0;
  var __presetWriteLockUntil = 0;

  function getPreset(_name) {
    return clone(__preset);
  }
  function getLoadedPresetName() {
    return (__preset && __preset.name) || '';
  }
  function getPresetNames() {
    return clone(__presetNames);
  }
  async function replacePreset(name, nextPreset) {
    if (nextPreset && typeof nextPreset === 'object') {
      __preset = clone(nextPreset);
      __presetRpcInFlight++;
      __presetWriteLockUntil = Date.now() + 1800;
      try {
        await rpcCall('updatePreset', { name: name || 'in_use', preset: clone(__preset) });
      } finally {
        __presetRpcInFlight = Math.max(0, __presetRpcInFlight - 1);
        __presetWriteLockUntil = Date.now() + 1200;
      }
    }
    return clone(__preset);
  }
  async function setPreset(name, nextPreset) {
    return replacePreset(name, nextPreset);
  }
  async function updatePresetWith(name, updater) {
    if (typeof updater !== 'function') return clone(__preset);
    var draft = clone(__preset);
    var ret = await updater(draft);
    var next = (ret && typeof ret === 'object') ? ret : draft;
    __preset = clone(next);
    __presetRpcInFlight++;
    __presetWriteLockUntil = Date.now() + 1800;
    try {
      await rpcCall('updatePreset', { name: name || 'in_use', preset: clone(__preset) });
    } finally {
      __presetRpcInFlight = Math.max(0, __presetRpcInFlight - 1);
      __presetWriteLockUntil = Date.now() + 1200;
    }
    return clone(__preset);
  }
  function getTavernRegexes() {
    return [];
  }
  async function replaceTavernRegexes(_list) {
    return true;
  }
  async function updateTavernRegexesWith(updater) {
    try {
      if (typeof updater === 'function') await updater([]);
    } catch {}
    return [];
  }
  async function createChatMessages(_msgs) { return []; }
  async function deleteChatMessages(_ids) { return true; }
  async function generate(opts) {
    var res = await rpcCall('generate', opts || {});
    return (res && res.text) || '';
  }
  async function generateRaw(opts) {
    var res = await rpcCall('generateRaw', opts || {});
    return (res && res.text) || '';
  }

  var TH = {
    eventOn: eventOn,
    eventOnce: eventOnce,
    eventEmit: eventEmit,
    eventRemoveListener: eventRemoveListener,
    getVariables: getVariables,
    getAllVariables: getVariables,
    replaceVariables: replaceVariables,
    insertOrAssignVariables: insertOrAssignVariables,
    updateVariablesWith: updateVariablesWith,
    waitGlobalInitialized: waitGlobalInitialized,
    getChatMessages: getChatMessages,
    setChatMessages: setChatMessages,
    setChatMessage: setChatMessage,
    createChatMessages: createChatMessages,
    deleteChatMessages: deleteChatMessages,
    getLastMessageId: getLastMessageId,
    getCurrentMessageId: getCurrentMessageId,
    triggerSlash: triggerSlash,
    getButtonEvent: getButtonEvent,
    getScriptId: function() { return SCRIPT_ID; },
    getScriptData: function() { return __scriptData; },
    substitudeMacros: substitudeMacros,
    substituteParams: substitudeMacros,
    formatAsTavernRegexedString: function(s) { return String(s || ''); },
    getCurrentChatId: function() { return CHAT_ID; },
    getCharWorldbookNames: getCharWorldbookNames,
    getChatWorldbookName: getChatWorldbookName,
    getOrCreateChatWorldbook: getOrCreateChatWorldbook,
    getWorldbook: getWorldbook,
    replaceWorldbook: replaceWorldbook,
    updateWorldbookWith: updateWorldbookWith,
    createWorldbookEntries: createWorldbookEntries,
    getLorebookEntries: getWorldbook,
    setLorebookEntries: replaceWorldbook,
    getPreset: getPreset,
    getLoadedPresetName: getLoadedPresetName,
    getPresetNames: getPresetNames,
    replacePreset: replacePreset,
    setPreset: setPreset,
    updatePresetWith: updatePresetWith,
    getTavernRegexes: getTavernRegexes,
    replaceTavernRegexes: replaceTavernRegexes,
    updateTavernRegexesWith: updateTavernRegexesWith,
    generate: generate,
    generateRaw: generateRaw,
  };

  window.TavernHelper = TH;
  Object.keys(TH).forEach(function(k) { window[k] = TH[k]; });

  window.tavern_events = {
    MESSAGE_RECEIVED: 'message_received',
    MESSAGE_SENT: 'message_sent',
    MESSAGE_UPDATED: 'message_updated',
    CHAT_CHANGED: 'chat_changed',
    GENERATION_STARTED: 'generation_started',
    GENERATION_ENDED: 'generation_ended',
    GENERATION_AFTER_COMMANDS: 'generation_after_commands',
  };

  window.SillyTavern = {
    getCurrentChatId: function() { return CHAT_ID; },
    generating: false,
    saveChat: async function() { return true; },
    updateReasoningUI: function() {},
    getContext: function() {
      return {
        chatId: CHAT_ID,
        characterId: 0,
        chat: clone(__messages),
        characters: [{ name: CHAR_NAME }],
        name1: USER_NAME,
        name2: CHAR_NAME,
        variables: clone(__vars),
        chatCompletionSettings: {
          prompts: clone((__preset && __preset.prompts) || []),
          prompt_order: [],
        },
        eventSource: { on: eventOn, once: eventOnce, emit: eventEmit, removeListener: eventRemoveListener },
        eventTypes: window.tavern_events,
      };
    },
    eventSource: { on: eventOn, once: eventOnce, emit: eventEmit, removeListener: eventRemoveListener },
    event_types: window.tavern_events,
    executeSlashCommands: triggerSlash,
    toastr: window.toastr,
  };

  // Receive live updates & RPC replies from AetherRP host
  window.addEventListener('message', function(ev) {
    var d = ev.data;
    if (!d || typeof d !== 'object') return;
    if (d.type === 'aether:th-rpc-result' && d.reqId && __rpcPending.has(d.reqId)) {
      var entry = __rpcPending.get(d.reqId);
      __rpcPending.delete(d.reqId);
      clearTimeout(entry.timer);
      if (d.error) entry.reject(new Error(d.error));
      else entry.resolve(d.result);
      return;
    }
    if (d.type === 'aether-chat-event' || d.type === 'aether:th-sync') {
      if (Array.isArray(d.messages)) __messages = d.messages;
      if (d.worldbookMeta) __wbMeta = d.worldbookMeta;
      if (d.presetData && typeof d.presetData === 'object') {
        if (__presetRpcInFlight === 0 && Date.now() >= __presetWriteLockUntil) {
          __preset = clone(d.presetData);
        }
      }
      if (Array.isArray(d.presetNames)) __presetNames = clone(d.presetNames);
      if (d.statData && typeof d.statData === 'object') {
        __vars.stat_data = clone(d.statData);
        window.AETHER_STAT_DATA = __vars.stat_data;
        eventEmit(MVU_EVENTS.VARIABLE_UPDATE_ENDED, clone(__vars));
      }
      if (d.event) eventEmit(d.event, Math.max(0, __messages.length - 1));
    } else if (d.type === 'aether-script-button' && d.buttonName) {
      eventEmit(getButtonEvent(d.buttonName));
      eventEmit(d.buttonName);
    }
  });
})();
</script>`;
}
