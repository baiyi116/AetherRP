import React, { useEffect, useRef, useState } from 'react';
import {
  Send,
  Square,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  RefreshCw,
  Pencil,
  Trash2,
  GitBranch,
  Layers,
  Check,
  X,
  Eye,
  EyeOff,
  BookOpen,
  FastForward,
  Scissors,
  Download,
  Upload,
  Plus,
  Sparkles,
  Brain,
  Activity,
  Clapperboard,
  Wand2,
  ArrowDown,
  PanelLeftOpen,
  SlidersHorizontal,
  Maximize2,
  Minimize2,
} from 'lucide-react';
import type {
  AssembledPromptResult,
  CharacterCard,
  ChatBgTaskStatus,
  ChatMessage,
  ChatSession,
  Lorebook,
  Persona,
  PluginItem,
  Preset,
  QuickReplyItem,
  RegexRule,
} from '../types';
import { api, consumeSSE } from '../api';
import { PromptInspector } from './PromptInspector';
import { MessageContent } from './MessageContent';
import { MemoryPanel } from './MemoryPanel';
import { StatusPanel } from './StatusPanel';
import { DirectorPanel } from './DirectorPanel';
import { ConflictBanner } from './ConflictBanner';
import { ScriptHost } from './ScriptHost';
import { PluginFrame } from './PluginFrame';
import { FloatingPluginDock } from './FloatingPluginDock';

interface Props {
  chat: ChatSession;
  character: CharacterCard;
  characters?: CharacterCard[];
  messages: ChatMessage[];
  presets: Preset[];
  personas: Persona[];
  lorebooks: Lorebook[];
  regexRules: RegexRule[];
  quickReplies: QuickReplyItem[];
  onQuickRepliesChange: (list: QuickReplyItem[]) => void;
  onMessagesChange: (msgs: ChatMessage[]) => void;
  onChatUpdated: (chat: ChatSession) => void;
  onBranchCreated: (newChat: ChatSession, msgs: ChatMessage[]) => void;
  scriptsMuted?: boolean;
  onToggleScriptsMuted?: (muted: boolean) => void;
  plugins?: PluginItem[];
  isMobileLayout?: boolean;
  sidebarCollapsed?: boolean;
  onToggleSidebar?: () => void;
  onPluginStorageSynced?: (pluginId: string, storageData: Record<string, any>) => void;
  onPresetUpdated?: (preset: Preset) => void;
  onRefreshAll?: () => void;
}

function applyDisplayMacros(text: string, charName: string, userName: string): string {
  return text
    .replace(/\{\{char\}\}|<char>/gi, charName)
    .replace(/\{\{user\}\}|<user>/gi, userName);
}

function applyDisplayRegex(text: string, rules: RegexRule[], role: string): string {
  const placement = role === 'user' ? 1 : 2;
  let out = text;
  for (const r of rules) {
    if (!r.enabled || r.promptOnly || !r.placement.includes(placement)) continue;
    try {
      let re: RegExp;
      if (r.findRegex.startsWith('/') && r.findRegex.lastIndexOf('/') > 0) {
        const last = r.findRegex.lastIndexOf('/');
        re = new RegExp(r.findRegex.slice(1, last), r.findRegex.slice(last + 1));
      } else {
        re = new RegExp(r.findRegex, 'g');
      }
      const isRichIframeCard =
        (r.replaceString || '').length > 200 &&
        /<!doctype|<html\b|<style\b|<script\b|```html/i.test(r.replaceString || '');
      if (isRichIframeCard) {
        out = out.replace(re, (...args) => {
          const full = args[0] as string;
          const rendered = full.replace(re, r.replaceString).replace(/^```(?:html)?\s*([\s\S]*?)```$/i, '$1').trim();
          return `\n<!--AETHER_IFRAME_START-->${rendered}<!--AETHER_IFRAME_END-->\n`;
        });
      } else {
        out = out.replace(re, r.replaceString);
      }
    } catch {
      // ignore invalid regex
    }
  }
  return out;
}

function stripStatusBlocksForCleanView(text: string, customTags: string[]): string {
  let out = text;
  const tags = Array.from(
    new Set([
      'status',
      'status_bar',
      'statusbar',
      'status_window',
      'status_panel',
      'body_record',
      'state',
      'stats',
      'character_status',
      'char_status',
      'scene_status',
      'info_panel',
      'game_status',
      'hud',
      'panel',
      'SFW',
      'NSFW',
      'UpdateVariable',
      'update',
      'json_patch',
      'mvu',
      ...customTags,
    ])
  ).filter(Boolean);
  if (tags.length > 0) {
    const escaped = tags.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
    out = out.replace(new RegExp(`<(${escaped})\\b[^>]*>[\\s\\S]*?<\\/\\1>`, 'gi'), '');
  }
  // Also strip unknown custom tags whose body is a pure JSON status object
  out = out.replace(/<([a-zA-Z][a-zA-Z0-9_\-]{1,32})\b[^>]*>([\s\S]*?)<\/\1>/g, (full, _tag: string, inner: string) => {
    const t = inner.trim();
    if (t.startsWith('{') && t.endsWith('}')) {
      try {
        const obj = JSON.parse(t);
        if (obj && typeof obj === 'object' && !Array.isArray(obj) && Object.keys(obj).length >= 2) return '';
      } catch {
        // keep
      }
    }
    return full;
  });
  out = out.replace(/<details\b[^>]*>[\s\S]*?<summary\b[^>]*>([\s\S]*?)<\/summary>[\s\S]*?<\/details>/gi, (m, sum: string) => {
    const plain = sum.replace(/<[^>]+>/g, '').trim();
    return /状态|时间与地点|属性|好感|面板|追踪|档案|位置信息|status|hud/i.test(plain) ? '' : m;
  });
  return out.replace(/\n{3,}/g, '\n\n').trim();
}

export const ChatView: React.FC<Props> = ({
  chat,
  character,
  characters = [],
  messages,
  presets,
  personas,
  lorebooks,
  regexRules,
  quickReplies,
  onQuickRepliesChange,
  onMessagesChange,
  onChatUpdated,
  onBranchCreated,
  scriptsMuted = false,
  onToggleScriptsMuted,
  plugins = [],
  isMobileLayout = false,
  sidebarCollapsed = false,
  onToggleSidebar,
  onPluginStorageSynced,
  onPresetUpdated,
  onRefreshAll,
}) => {
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [streamText, setStreamText] = useState('');
  const [streamingMsgId, setStreamingMsgId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [showRawText, setShowRawText] = useState(false);
  const [showInspector, setShowInspector] = useState(false);
  const [inspectorData, setInspectorData] = useState<AssembledPromptResult | null>(null);
  const [inspectorLoading, setInspectorLoading] = useState(false);
  const [showLbPicker, setShowLbPicker] = useState(false);
  const [lbPickerQuery, setLbPickerQuery] = useState('');
  const [showOtherCharLbs, setShowOtherCharLbs] = useState(false);
  const [rightPanel, setRightPanel] = useState<string>('none');
  const [activeToolbarPluginId, setActiveToolbarPluginId] = useState<string | null>(null);
  const [pluginToast, setPluginToast] = useState<string | null>(null);
  const [bgStatus, setBgStatus] = useState<ChatBgTaskStatus | null>(null);
  const [chatVars, setChatVars] = useState<Record<string, any>>({});
  const [wbMeta, setWbMeta] = useState<{ primary: string | null; additional: string[]; chatBookName: string | null }>({
    primary: null,
    additional: [],
    chatBookName: null,
  });
  const [rightPanelWidth, setRightPanelWidth] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('aetherrp_right_panel_width'));
      return saved >= 320 && saved <= 960 ? saved : 460;
    } catch {
      return 460;
    }
  });
  const [panelRefreshSignal, setPanelRefreshSignal] = useState(0);
  const [stripStatusInChat, setStripStatusInChat] = useState(true);
  const [customStatusTags, setCustomStatusTags] = useState<string[]>([]);
  const [addingQr, setAddingQr] = useState(false);
  const [qrLabel, setQrLabel] = useState('');
  const [qrContent, setQrContent] = useState('');
  const [qrActionType, setQrActionType] = useState<'send' | 'setinput' | 'slash' | 'transport'>('send');
  const [showChatConfig, setShowChatConfig] = useState(false);
  const [showMobileTools, setShowMobileTools] = useState(false);
  const [showMobileComposerMenu, setShowMobileComposerMenu] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [assistingInput, setAssistingInput] = useState(false);
  const [showScrollBottom, setShowScrollBottom] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const scrollAreaRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const presetRefreshTimerRef = useRef<number | null>(null);
  const inputRef = useRef(input);
  inputRef.current = input;

  // Expose lightweight SillyTavern `#send_textarea` / `#send_but` compatibility hook on window.$
  // so interactive card UIs (e.g. 主播模拟器创角页) can read & write the chat composer directly!
  useEffect(() => {
    const win = window as any;
    const prevDollar = win.$;
    const aetherDollar = (selector: any) => {
      if (selector === '#send_textarea') {
        const wrapper = {
          length: 1,
          0: composerRef.current,
          val(next?: any) {
            if (arguments.length === 0) return inputRef.current;
            const str = String(next ?? '');
            inputRef.current = str;
            setInput(str);
            return wrapper;
          },
          trigger() {
            return wrapper;
          },
          focus() {
            composerRef.current?.focus();
            return wrapper;
          },
        };
        return wrapper;
      }
      if (selector === '#send_but') {
        const btnWrapper = {
          length: 1,
          click() {
            handleSend();
            return btnWrapper;
          },
          trigger(ev?: string) {
            if (!ev || ev === 'click') handleSend();
            return btnWrapper;
          },
        };
        return btnWrapper;
      }
      if (typeof selector === 'string') {
        const el = document.querySelector(selector);
        return { length: el ? 1 : 0, 0: el, val: () => '', trigger: () => ({}) };
      }
      return { length: 0, val: () => '', trigger: () => ({}) };
    };
    win.$ = aetherDollar;
    return () => {
      if (prevDollar === undefined) delete win.$;
      else win.$ = prevDollar;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chat.id]);

  // Close desktop top-dropdown companion panel on Escape (when not typing in a form field)
  useEffect(() => {
    if (isMobileLayout || rightPanel === 'none') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const tag = (document.activeElement?.tagName || '').toUpperCase();
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      setRightPanel('none');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isMobileLayout, rightPanel]);

  // Auto-grow composer height up to 220px for comfortable long RP writing
  useEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(220, Math.max(38, el.scrollHeight))}px`;
  }, [input]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, streamText]);

  useEffect(() => {
    api.getPhase2Config().then((p2) => {
      setStripStatusInChat(Boolean(p2.status?.enabled && p2.status?.stripFromMainChat));
    }).catch(() => {});
    api.listStatusTemplates().then((r) => setCustomStatusTags(r.customTags || [])).catch(() => {});
    api.getChatVariables(chat.id).then((r) => setChatVars(r.statData || {})).catch(() => setChatVars({}));
    api
      .getThWorldbooks(chat.id)
      .then((r) => setWbMeta({ primary: r.primary, additional: r.additional, chatBookName: r.chatBookName }))
      .catch(() => {});
  }, [chat.id, panelRefreshSignal]);

  // Poll lightweight background task status (memory / clock / outline / status) after replies
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const poll = async (attemptsLeft: number) => {
      try {
        const st = await api.getChatBgStatus(chat.id);
        if (!active) return;
        setBgStatus(st);
        const anyRunning = Object.values(st).some((x) => x.state === 'running');
        if (anyRunning && attemptsLeft > 0) {
          timer = setTimeout(() => poll(attemptsLeft - 1), 1500);
        }
      } catch {
        // ignore
      }
    };
    poll(15);
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
  }, [chat.id, panelRefreshSignal]);

  // Listen to interactive postMessage events from SandboxedHtmlFrame & ScriptHost (TavernHelper Compatibility Bridge)
  useEffect(() => {
    const execSlash = (rawCmd: string) => {
      const parts = String(rawCmd || '')
        .split('|')
        .map((s) => s.trim())
        .filter(Boolean);
      for (const part of parts) {
        if (/^\/(?:send|sendas\s+\S+)\s+/i.test(part)) {
          const text = part.replace(/^\/(?:send|sendas\s+\S+)\s+/i, '').trim();
          if (text) handleSend(text);
        } else if (/^\/setinput\s+/i.test(part)) {
          setInput(part.replace(/^\/setinput\s+/i, '').trim());
        } else if (/^\/trigger\b/i.test(part)) {
          handleSend('');
        } else if (/^\/echo\s+/i.test(part)) {
          setPluginToast(part.replace(/^\/echo\s+/i, '').trim());
          setTimeout(() => setPluginToast(null), 3500);
        } else if (!part.startsWith('/')) {
          handleSend(part);
        }
      }
    };

    const onMsg = (e: MessageEvent) => {
      const d = e.data;
      if (!d || typeof d !== 'object') return;
      if (d.type === 'aether:send' && typeof d.text === 'string' && d.text.trim()) {
        handleSend(d.text.trim());
      } else if (d.type === 'aether:th-slash' && typeof d.command === 'string') {
        execSlash(d.command);
      } else if (d.type === 'aether:th-save-variables' && d.statData && typeof d.statData === 'object') {
        setChatVars(d.statData);
        api
          .saveChatVariables(chat.id, d.statData)
          .then(() => setPanelRefreshSignal((n) => n + 1))
          .catch(() => {});
      } else if (d.type === 'aether:th-rpc' && d.reqId && d.action) {
        const reply = (result?: any, error?: string) => {
          try {
            (e.source as Window | null)?.postMessage(
              { type: 'aether:th-rpc-result', reqId: d.reqId, result, error },
              '*'
            );
          } catch {
            // ignore
          }
        };
        (async () => {
          try {
            const p = d.payload || {};
            if (d.action === 'getOrCreateChatWorldbook') {
              const res = await api.getOrCreateThChatWorldbook(chat.id, p.name);
              setWbMeta((prev) => ({ ...prev, chatBookName: res.name }));
              onRefreshAll?.();
              reply(res);
            } else if (d.action === 'getWorldbook') {
              const res = await api.getThWorldbookEntries(chat.id, p.name);
              reply(res);
            } else if (d.action === 'replaceWorldbook') {
              const res = await api.saveThWorldbookEntries(chat.id, p.name, p.entries || []);
              onRefreshAll?.();
              reply(res);
            } else if (d.action === 'generate' || d.action === 'generateRaw') {
              const res = await api.thGenerate(chat.id, p);
              reply(res);
            } else if (d.action === 'updatePreset') {
              const targetId = chat.presetId || presets.find((pr) => pr.isActive)?.id || presets[0]?.id || '';
              const curPreset = presets.find((pr) => pr.id === targetId);
              if (!curPreset) {
                reply(null, 'No active preset found');
              } else {
                const incoming = p.preset || {};
                const incomingPrompts: any[] = Array.isArray(incoming.prompts) ? incoming.prompts : [];
                const byId = new Map(curPreset.prompts.map((b) => [b.identifier, b]));
                const nextPrompts = curPreset.prompts.map((b) => {
                  const found = incomingPrompts.find((ip) => ip && (ip.identifier === b.identifier || ip.id === b.identifier));
                  if (!found) return b;
                  return {
                    ...b,
                    name: typeof found.name === 'string' ? found.name : b.name,
                    role: found.role === 'user' || found.role === 'assistant' ? found.role : (found.role === 'system' ? 'system' : b.role),
                    content: typeof found.content === 'string' ? found.content : b.content,
                    enabled: typeof found.enabled === 'boolean' ? found.enabled : b.enabled,
                  };
                });
                // Append any newly created prompt blocks added by preset scripts
                for (const ip of incomingPrompts) {
                  const ident = ip?.identifier || ip?.id;
                  if (ident && !byId.has(ident)) {
                    nextPrompts.push({
                      identifier: String(ident),
                      name: String(ip.name || ident),
                      role: ip.role === 'user' || ip.role === 'assistant' ? ip.role : 'system',
                      content: String(ip.content || ''),
                      enabled: Boolean(ip.enabled),
                      marker: Boolean(ip.marker),
                      injectionPosition: ip.injection_position === 1 ? 1 : 0,
                      injectionDepth: Number(ip.injection_depth ?? 4),
                      zone: 'dynamic_tail',
                    });
                  }
                }
                const savedPreset = await api.updatePreset(curPreset.id, {
                  ...curPreset,
                  temperature:
                    typeof incoming.settings?.temperature === 'number'
                      ? incoming.settings.temperature
                      : curPreset.temperature,
                  topP:
                    typeof incoming.settings?.top_p === 'number' ? incoming.settings.top_p : curPreset.topP,
                  maxTokens:
                    typeof incoming.settings?.max_tokens === 'number'
                      ? incoming.settings.max_tokens
                      : curPreset.maxTokens,
                  prompts: nextPrompts,
                });
                onPresetUpdated?.(savedPreset);
                if (presetRefreshTimerRef.current) window.clearTimeout(presetRefreshTimerRef.current);
                presetRefreshTimerRef.current = window.setTimeout(() => {
                  presetRefreshTimerRef.current = null;
                  onRefreshAll?.();
                }, 800);
                reply({ ok: true });
              }
            } else {
              reply(null, `Unsupported RPC action: ${d.action}`);
            }
          } catch (err: any) {
            reply(null, err?.message || 'RPC execution failed');
          }
        })();
      } else if (d.type === 'aether:th-set-messages' && Array.isArray(d.updates)) {
        for (const u of d.updates) {
          if (typeof u.message_id === 'number') {
            const target = messages[u.message_id];
            if (target) {
              const patch: { activeSwipe?: number; content?: string } = {};
              if (typeof u.swipe_id === 'number') patch.activeSwipe = u.swipe_id;
              if (typeof u.message === 'string') patch.content = u.message;
              if (patch.activeSwipe !== undefined || patch.content !== undefined) {
                api
                  .updateMessage(chat.id, target.id, patch)
                  .then((updatedMsg) => {
                    onMessagesChange(messages.map((m) => (m.id === updatedMsg.id ? updatedMsg : m)));
                  })
                  .catch(() => {});
              }
            }
          }
        }
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  });

  const activePresetId = chat.presetId || presets.find((p) => p.isActive)?.id || presets[0]?.id || '';
  const activePersona =
    personas.find((p) => p.id === chat.personaId) || personas.find((p) => p.isDefault) || personas[0];
  const activePersonaId = activePersona?.id || '';
  const userName = activePersona?.name || '你';

  const effectivePlugins = plugins.filter((p) => {
    if (!p.enabled || p.scope === 'orphaned') return false;
    if (p.scope === 'character') return p.targetId === character.id;
    if (p.scope === 'preset') return p.targetId === activePresetId;
    return true;
  });

  const charBoundSet = new Set(character.linkedLorebookIds || []);
  const personaBoundSet = new Set(activePersona?.linkedLorebookIds || []);
  const effectiveLorebookCount = lorebooks.filter(
    (lb) =>
      lb.enabledGlobal ||
      charBoundSet.has(lb.id) ||
      personaBoundSet.has(lb.id) ||
      chat.activeLorebookIds.includes(lb.id)
  ).length;

  // Scoped display regexes: global + active preset + active character
  const effectiveDisplayRegex = regexRules.filter(
    (r) =>
      r.scope === 'global' ||
      (r.scope === 'preset' && r.targetId === activePresetId) ||
      (r.scope === 'character' && r.targetId === character.id)
  );

  const handleInspect = async (runAiCurator = false) => {
    setShowInspector(true);
    setInspectorLoading(true);
    try {
      const res = await api.inspectPrompt(chat.id, input, runAiCurator);
      setInspectorData(res);
    } catch (e: any) {
      setError(e.message);
      setShowInspector(false);
    } finally {
      setInspectorLoading(false);
    }
  };

  const handleSend = async (overrideText?: string) => {
    if (streaming) return;
    const text = (overrideText !== undefined ? overrideText : input).trim();
    if (overrideText === undefined) setInput('');

    setError(null);
    setStreaming(true);
    setStreamingMsgId(null);
    setStreamText('');
    const ac = new AbortController();
    abortRef.current = ac;

    let currentMsgs = [...messages];
    let pendingAssistantText = '';

    try {
      await consumeSSE(`/api/chats/${chat.id}/send`, { content: text }, {
        signal: ac.signal,
        onEvent: (event, data) => {
          if (event === 'user_message') {
            currentMsgs = [...currentMsgs, data as ChatMessage];
            onMessagesChange(currentMsgs);
          } else if (event === 'chunk') {
            pendingAssistantText += data.delta || '';
            setStreamText(pendingAssistantText);
          } else if (event === 'done') {
            currentMsgs = [...currentMsgs, data as ChatMessage];
            onMessagesChange(currentMsgs);
            setStreamText('');
            // Refresh memory & status panels shortly after async background tasks
            setTimeout(() => setPanelRefreshSignal((n) => n + 1), 2200);
          } else if (event === 'error') {
            setError(data.message || '生成出错');
          }
        },
      });
    } catch (e: any) {
      if (e.name !== 'AbortError') setError(e.message || '网络请求失败');
    } finally {
      setStreaming(false);
      setStreamText('');
      abortRef.current = null;
    }
  };

  const handleContinue = async () => {
    if (streaming) return;
    const last = messages[messages.length - 1];
    if (!last || last.role !== 'assistant') return;

    setError(null);
    setStreaming(true);
    setStreamingMsgId(last.id);
    const baseText = last.swipes[last.activeSwipe] ?? '';
    setStreamText(baseText);
    const ac = new AbortController();
    abortRef.current = ac;

    let acc = baseText;
    try {
      await consumeSSE(`/api/chats/${chat.id}/continue`, {}, {
        signal: ac.signal,
        onEvent: (event, data) => {
          if (event === 'chunk') {
            acc += data.delta || '';
            setStreamText(acc);
          } else if (event === 'done') {
            const updated = data as ChatMessage;
            onMessagesChange(messages.map((m) => (m.id === updated.id ? updated : m)));
            setStreamText('');
          } else if (event === 'error') {
            setError(data.message || '继续生成失败');
          }
        },
      });
    } catch (e: any) {
      if (e.name !== 'AbortError') setError(e.message);
    } finally {
      setStreaming(false);
      setStreamingMsgId(null);
      setStreamText('');
      abortRef.current = null;
    }
  };

  const startDrawerResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = rightPanelWidth;
    const onMove = (ev: MouseEvent) => {
      const next = Math.max(320, Math.min(960, startW + (startX - ev.clientX)));
      setRightPanelWidth(next);
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  useEffect(() => {
    try {
      localStorage.setItem('aetherrp_right_panel_width', String(rightPanelWidth));
    } catch {
      // ignore
    }
  }, [rightPanelWidth]);

  const handleStop = () => {
    abortRef.current?.abort();
  };

  const handleSwipeChange = async (msg: ChatMessage, delta: number) => {
    const nextIdx = msg.activeSwipe + delta;
    if (nextIdx < 0 || nextIdx >= msg.swipes.length) return;
    const updated = await api.updateMessage(chat.id, msg.id, { activeSwipe: nextIdx });
    onMessagesChange(messages.map((m) => (m.id === msg.id ? updated : m)));
  };

  const handleSwipeRegenerate = async (msg: ChatMessage) => {
    if (streaming) return;
    setError(null);
    setStreaming(true);
    setStreamingMsgId(msg.id);
    setStreamText('');
    const ac = new AbortController();
    abortRef.current = ac;

    let acc = '';
    try {
      await consumeSSE(`/api/chats/${chat.id}/messages/${msg.id}/swipe-regenerate`, {}, {
        signal: ac.signal,
        onEvent: (event, data) => {
          if (event === 'chunk') {
            acc += data.delta || '';
            setStreamText(acc);
          } else if (event === 'done') {
            const updated = data as ChatMessage;
            onMessagesChange(messages.map((m) => (m.id === updated.id ? updated : m)));
            setStreamText('');
          } else if (event === 'error') {
            setError(data.message || '重生成失败');
          }
        },
      });
    } catch (e: any) {
      if (e.name !== 'AbortError') setError(e.message);
    } finally {
      setStreaming(false);
      setStreamingMsgId(null);
      setStreamText('');
      abortRef.current = null;
    }
  };

  const handleSaveEdit = async (msg: ChatMessage) => {
    const updated = await api.updateMessage(chat.id, msg.id, { content: editDraft });
    onMessagesChange(messages.map((m) => (m.id === msg.id ? updated : m)));
    setEditingMsgId(null);
  };

  const handleDeleteMessage = async (msg: ChatMessage, truncateAfter: boolean) => {
    if (truncateAfter && !window.confirm('确定删除此楼层及后面的所有消息（回档重来）？')) return;
    await api.deleteMessage(chat.id, msg.id, truncateAfter);
    if (truncateAfter) {
      onMessagesChange(messages.filter((m) => m.sortOrder < msg.sortOrder));
    } else {
      onMessagesChange(messages.filter((m) => m.id !== msg.id));
    }
    setPanelRefreshSignal((n) => n + 1);
  };

  const handleBranch = async (msg: ChatMessage) => {
    const res = await api.branchChat(chat.id, msg.id, `${chat.title} · 分支`);
    onBranchCreated(res.chat, res.messages);
  };

  const handleImportJsonl = async (file: File | undefined) => {
    if (!file) return;
    try {
      const res = await api.importChatJsonl(character.id, file);
      onBranchCreated(res.chat, res.messages);
    } catch (e: any) {
      setError(`导入 .jsonl 失败: ${e.message}`);
    }
  };

  const toggleChatLorebook = async (lbId: string) => {
    const set = new Set(chat.activeLorebookIds);
    if (set.has(lbId)) set.delete(lbId);
    else set.add(lbId);
    const updated = await api.updateChat(chat.id, { activeLorebookIds: Array.from(set) });
    onChatUpdated(updated);
  };

  const handleAddQuickReply = async () => {
    if (!qrLabel.trim() || !qrContent.trim()) return;
    const next: QuickReplyItem[] = [
      ...quickReplies,
      { id: `qr_${Date.now()}`, label: qrLabel.trim(), content: qrContent.trim(), actionType: qrActionType },
    ];
    const saved = await api.saveQuickReplies(next);
    onQuickRepliesChange(saved);
    setQrLabel('');
    setQrContent('');
    setQrActionType('send');
    setAddingQr(false);
  };

  const handleRunQuickReply = async (qr: QuickReplyItem) => {
    const kind = qr.actionType || (qr.content.trim().startsWith('/') ? 'slash' : 'send');
    if (kind === 'setinput') {
      setInput(qr.content);
      composerRef.current?.focus();
    } else if (kind === 'transport') {
      const target =
        qr.content === 'squash' || qr.content === 'tool_buffer' || qr.content === 'standard'
          ? qr.content
          : chat.transportMode === 'standard'
          ? 'tool_buffer'
          : 'standard';
      const updated = await api.updateChat(chat.id, { transportMode: target });
      onChatUpdated(updated);
    } else if (kind === 'slash') {
      const parts = qr.content.split('|').map((s) => s.trim()).filter(Boolean);
      for (const part of parts) {
        if (/^\/send\s+/i.test(part)) {
          const text = part.replace(/^\/send\s+/i, '').trim();
          if (text) handleSend(text);
        } else if (/^\/setinput\s+/i.test(part)) {
          setInput(part.replace(/^\/setinput\s+/i, '').trim());
        } else if (/^\/trigger\b/i.test(part)) {
          handleSend('');
        }
      }
    } else {
      handleSend(qr.content);
    }
  };

  const handleDeleteQuickReply = async (id: string) => {
    const next = quickReplies.filter((q) => q.id !== id);
    const saved = await api.saveQuickReplies(next);
    onQuickRepliesChange(saved);
  };

  const handleAssistInput = async () => {
    if (streaming || assistingInput) return;
    setAssistingInput(true);
    setError(null);
    try {
      const res = await api.assistUserInput(chat.id, input);
      setInput(res.suggestion);
    } catch (e: any) {
      setError(`AI 帮答失败: ${e.message}`);
    } finally {
      setAssistingInput(false);
    }
  };

  const lastMessage = messages[messages.length - 1];
  const canContinue = !streaming && lastMessage && lastMessage.role === 'assistant';

  return (
    <div className={`flex h-full bg-zinc-950 ${isMobileLayout ? 'overflow-hidden' : 'overflow-visible'}`}>
      <div className={`aether-chat-area flex-1 min-w-0 flex flex-col h-full ${isMobileLayout ? 'overflow-hidden' : 'overflow-visible'}`}>
      {/* Upper Layer · Compact Single-Row Top Control Bar */}
      <div
        className={`shrink-0 flex items-center justify-between gap-2 px-3 py-1.5 border-b border-zinc-800/80 bg-zinc-900/85 backdrop-blur relative z-30 ${
          isMobileLayout ? 'flex-wrap' : 'flex-nowrap'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0" title={`${character.name} · ${chat.title}`}>
          {sidebarCollapsed && onToggleSidebar && (
            <button
              onClick={onToggleSidebar}
              className="p-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700/80 text-zinc-300 hover:text-white transition shrink-0"
              title="展开左侧边栏"
            >
              <PanelLeftOpen className="w-3.5 h-3.5" />
            </button>
          )}
          {character.avatarPath ? (
            <img
              src={character.avatarPath}
              alt={character.name}
              className="w-7 h-7 rounded-lg object-cover border border-zinc-700 shrink-0"
            />
          ) : (
            <div className="w-7 h-7 rounded-lg bg-indigo-600/30 border border-indigo-500/40 flex items-center justify-center text-xs font-bold text-indigo-300 shrink-0">
              {character.name.slice(0, 1)}
            </div>
          )}
          <div className="min-w-0 flex items-center gap-1.5">
            <span className="text-xs font-semibold text-zinc-100 truncate max-w-[140px] sm:max-w-[180px]">
              {character.name}
            </span>
            {chat.transportMode && chat.transportMode !== 'standard' && (
              <span
                className={`text-[10px] px-1.5 py-0.5 rounded font-normal shrink-0 ${
                  chat.transportMode === 'tool_buffer'
                    ? 'bg-amber-950/70 border border-amber-500/40 text-amber-200'
                    : 'bg-cyan-950/70 border border-cyan-500/40 text-cyan-200'
                }`}
              >
                {chat.transportMode === 'tool_buffer' ? '工具封装' : '压平重组'}
              </span>
            )}
          </div>
        </div>

        {isMobileLayout ? (
          /* Mobile Portrait: Strictly single-row compact actions + collapsible tool drawer */
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={() => {
                setShowMobileTools(false);
                setRightPanel((p) => (p === 'status' ? 'none' : 'status'));
              }}
              className={`flex items-center gap-1 text-[11px] border rounded-lg px-2 py-1 transition-colors whitespace-nowrap ${
                rightPanel === 'status'
                  ? 'bg-sky-600/25 border-sky-500/50 text-sky-200'
                  : 'bg-zinc-900 border-zinc-700/80 text-sky-300'
              }`}
              title="状态中心"
            >
              <Activity className="w-3.5 h-3.5" />
              状态
            </button>
            <button
              onClick={() => setShowMobileTools((v) => !v)}
              className={`flex items-center gap-1 text-[11px] border rounded-lg px-2 py-1 transition-colors whitespace-nowrap ${
                showMobileTools
                  ? 'bg-indigo-600 border-indigo-500 text-white'
                  : 'bg-zinc-900 border-zinc-700/80 text-zinc-200'
              }`}
              title="展开对话工具箱"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              工具
            </button>
          </div>
        ) : (
        <div className="flex items-center gap-1 shrink-0 flex-nowrap">
          {/* Unified Per-Chat Config Popover (expands rightward from upper layer, never clipped) */}
          {!focusMode && (
            <div className="relative">
              <button
                onClick={() => {
                  setShowChatConfig((v) => !v);
                  setShowLbPicker(false);
                }}
                className={`flex items-center gap-1 text-[11px] border rounded-lg px-2 py-1 transition-colors whitespace-nowrap ${
                  showChatConfig
                    ? 'bg-indigo-600/25 border-indigo-500/50 text-indigo-200'
                    : 'bg-zinc-900 hover:bg-zinc-800 border-zinc-700/80 text-zinc-200'
                }`}
                title="管理本对话预设、人设、发包通道、世界书、导入导出与原文切换"
              >
                <SlidersHorizontal className="w-3 h-3 text-indigo-400" />
                配置
              </button>

              {showChatConfig && !isMobileLayout && (
                <div className="absolute left-0 mt-1.5 w-80 max-h-[78vh] overflow-y-auto bg-zinc-900/98 backdrop-blur border border-zinc-700 rounded-xl shadow-2xl p-3 z-50 space-y-3">
                  <div className="flex items-center justify-between border-b border-zinc-800 pb-2">
                    <span className="text-xs font-semibold text-zinc-200">本对话配置</span>
                    <button onClick={() => setShowChatConfig(false)} className="text-zinc-400 hover:text-white">
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="space-y-2 text-xs">
                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-1">对话预设</label>
                      <select
                        value={activePresetId}
                        onChange={async (e) => {
                          const updated = await api.updateChat(chat.id, { presetId: e.target.value });
                          onChatUpdated(updated);
                        }}
                        className="w-full text-xs bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-zinc-200"
                      >
                        {presets.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[11px] text-zinc-400 mb-1">用户人设</label>
                        <select
                          value={activePersonaId}
                          onChange={async (e) => {
                            const updated = await api.updateChat(chat.id, { personaId: e.target.value });
                            onChatUpdated(updated);
                          }}
                          className="w-full text-xs bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-1.5 text-zinc-200"
                        >
                          {personas.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] text-zinc-400 mb-1">发包协议通道</label>
                        <select
                          value={chat.transportMode || 'standard'}
                          onChange={async (e) => {
                            const nextMode = e.target.value as 'standard' | 'squash' | 'tool_buffer';
                            const updated = await api.updateChat(chat.id, { transportMode: nextMode });
                            onChatUpdated(updated);
                          }}
                          className="w-full text-xs bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-1.5 text-zinc-200"
                        >
                          <option value="standard">标准直连（默认）</option>
                          <option value="squash">压平重组</option>
                          <option value="tool_buffer">工具封装</option>
                        </select>
                      </div>
                    </div>

                    {/* Lorebooks inline list */}
                    <div>
                      <button
                        type="button"
                        onClick={() => setShowLbPicker((v) => !v)}
                        className="w-full flex items-center justify-between text-xs bg-zinc-950 hover:bg-zinc-800/80 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-zinc-200"
                      >
                        <span className="flex items-center gap-1.5">
                          <BookOpen className="w-3.5 h-3.5 text-violet-400" />
                          挂载世界书 ({effectiveLorebookCount})
                        </span>
                        <span className="text-[10px] text-zinc-400">{showLbPicker ? '收起' : '展开'}</span>
                      </button>
                      {showLbPicker && (
                        <div className="mt-1.5 bg-zinc-950 border border-zinc-800 rounded-lg p-1.5 space-y-1.5">
                          <input
                            value={lbPickerQuery}
                            onChange={(e) => setLbPickerQuery(e.target.value)}
                            placeholder="搜索世界书..."
                            className="w-full bg-zinc-900 border border-zinc-800 rounded-md px-2 py-1 text-[11px] text-zinc-200 focus:outline-none focus:border-violet-500"
                          />
                          <div className="max-h-44 overflow-y-auto space-y-1">
                            {lorebooks.length === 0 ? (
                              <div className="text-xs text-zinc-500 px-2 py-2 text-center">暂无世界书</div>
                            ) : (() => {
                              const otherCharLbIds = new Set<string>();
                              for (const oc of characters) {
                                if (oc.id === character.id) continue;
                                for (const id of oc.linkedLorebookIds || []) otherCharLbIds.add(id);
                                if (oc.linkedLorebookId) otherCharLbIds.add(oc.linkedLorebookId);
                              }
                              const q = lbPickerQuery.trim().toLowerCase();
                              const matched = lorebooks.filter((lb) => !q || lb.name.toLowerCase().includes(q));
                              const primaryBooks = matched.filter((lb) => {
                                const isRelevant =
                                  lb.enabledGlobal ||
                                  charBoundSet.has(lb.id) ||
                                  personaBoundSet.has(lb.id) ||
                                  chat.activeLorebookIds.includes(lb.id);
                                return isRelevant || !otherCharLbIds.has(lb.id);
                              });
                              const otherCharBooks = matched.filter((lb) => !primaryBooks.includes(lb));

                              const renderLbRow = (lb: Lorebook) => {
                                const isGlobal = lb.enabledGlobal;
                                const isChar = charBoundSet.has(lb.id);
                                const isPersona = personaBoundSet.has(lb.id);
                                const isLocked = isGlobal || isChar || isPersona;
                                const checked = isLocked || chat.activeLorebookIds.includes(lb.id);
                                return (
                                  <label
                                    key={lb.id}
                                    className="flex items-center gap-2 px-1.5 py-1 rounded hover:bg-zinc-800 cursor-pointer text-xs text-zinc-200"
                                  >
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      disabled={isLocked}
                                      onChange={() => toggleChatLorebook(lb.id)}
                                      className="accent-violet-500"
                                    />
                                    <span className="truncate flex-1">{lb.name}</span>
                                    {isGlobal && <span className="text-[10px] px-1 rounded bg-emerald-500/20 text-emerald-300">全局</span>}
                                    {isChar && <span className="text-[10px] px-1 rounded bg-indigo-500/20 text-indigo-300">本卡</span>}
                                    {isPersona && <span className="text-[10px] px-1 rounded bg-sky-500/20 text-sky-300">人设</span>}
                                  </label>
                                );
                              };

                              return (
                                <>
                                  {primaryBooks.map(renderLbRow)}
                                  {otherCharBooks.length > 0 && (
                                    <div className="pt-1 border-t border-zinc-800/80">
                                      <button
                                        type="button"
                                        onClick={() => setShowOtherCharLbs((v) => !v)}
                                        className="w-full text-left px-1.5 py-1 text-[10px] text-zinc-500 hover:text-zinc-300"
                                      >
                                        {showOtherCharLbs ? '▾ 收起' : '▸ 展开'}其他角色专属世界书 ({otherCharBooks.length})
                                      </button>
                                      {showOtherCharLbs && otherCharBooks.map(renderLbRow)}
                                    </div>
                                  )}
                                </>
                              );
                            })()}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Utility actions */}
                    <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-zinc-800">
                      <button
                        onClick={() => setShowRawText((v) => !v)}
                        className="flex items-center justify-center gap-1 text-xs bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 rounded-lg py-1.5 text-zinc-300"
                      >
                        {showRawText ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        {showRawText ? '当前：原文' : '当前：渲染'}
                      </button>
                      <button
                        onClick={() => {
                          setShowChatConfig(false);
                          handleInspect(false);
                        }}
                        className="flex items-center justify-center gap-1 text-xs bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 rounded-lg py-1.5 text-zinc-300"
                      >
                        <Layers className="w-3.5 h-3.5 text-indigo-400" />
                        提示词透视
                      </button>
                      <label className="flex items-center justify-center gap-1 text-xs bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 rounded-lg py-1.5 text-zinc-300 cursor-pointer">
                        <Upload className="w-3.5 h-3.5" />
                        导入 .jsonl
                        <input
                          type="file"
                          accept=".jsonl"
                          className="hidden"
                          onChange={(e) => handleImportJsonl(e.target.files?.[0])}
                        />
                      </label>
                      <a
                        href={`/api/chats/${chat.id}/export-jsonl`}
                        className="flex items-center justify-center gap-1 text-xs bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 rounded-lg py-1.5 text-zinc-300"
                      >
                        <Download className="w-3.5 h-3.5" />
                        导出 .jsonl
                      </a>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Focus / Immersion Mode Toggle */}
          <button
            onClick={() => {
              setFocusMode((v) => !v);
              setShowChatConfig(false);
            }}
            className={`flex items-center gap-1 text-[11px] border rounded-lg px-2 py-1 transition-colors whitespace-nowrap ${
              focusMode
                ? 'bg-fuchsia-600/25 border-fuchsia-500/50 text-fuchsia-200'
                : 'bg-zinc-900 hover:bg-zinc-800 border-zinc-700/80 text-zinc-400 hover:text-zinc-200'
            }`}
            title={focusMode ? '退出沉浸阅读模式' : '进入沉浸阅读模式（隐藏次要工具栏与快捷栏）'}
          >
            {focusMode ? <Minimize2 className="w-3 h-3" /> : <Maximize2 className="w-3 h-3" />}
            {focusMode ? '退出' : '沉浸'}
          </button>

          <button
            onClick={() => setRightPanel((p) => (p === 'director' ? 'none' : 'director'))}
            className={`flex items-center gap-1 text-[11px] border rounded-lg px-2 py-1 transition-colors whitespace-nowrap ${
              rightPanel === 'director'
                ? 'bg-amber-600/25 border-amber-500/50 text-amber-200'
                : 'bg-zinc-900 hover:bg-zinc-800 border-zinc-700/80 text-amber-300'
            }`}
            title="导演台（大纲 / 节奏 / 时钟 / 杀八股）"
          >
            <Clapperboard className="w-3 h-3" />
            导演
          </button>

          <button
            onClick={() => setRightPanel((p) => (p === 'status' ? 'none' : 'status'))}
            className={`flex items-center gap-1 text-[11px] border rounded-lg px-2 py-1 transition-colors whitespace-nowrap ${
              rightPanel === 'status'
                ? 'bg-sky-600/25 border-sky-500/50 text-sky-200'
                : 'bg-zinc-900 hover:bg-zinc-800 border-zinc-700/80 text-sky-300'
            }`}
            title="状态中心"
          >
            <Activity className="w-3 h-3" />
            状态
          </button>

          <button
            onClick={() => setRightPanel((p) => (p === 'memory' ? 'none' : 'memory'))}
            className={`flex items-center gap-1 text-[11px] border rounded-lg px-2 py-1 transition-colors whitespace-nowrap ${
              rightPanel === 'memory'
                ? 'bg-emerald-600/25 border-emerald-500/50 text-emerald-200'
                : 'bg-zinc-900 hover:bg-zinc-800 border-zinc-700/80 text-emerald-300'
            }`}
            title="记忆库"
          >
            <Brain className="w-3 h-3" />
            记忆
          </button>

          {effectivePlugins
            .filter((p) => p.slot === 'side_tab')
            .map((p) => {
              const panelKey = `plugin:${p.id}`;
              const active = rightPanel === panelKey;
              return (
                <button
                  key={p.id}
                  onClick={() => setRightPanel((cur) => (cur === panelKey ? 'none' : panelKey))}
                  className={`flex items-center gap-1 text-[11px] border rounded-lg px-2 py-1 transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-violet-600/25 border-violet-500/50 text-violet-200'
                      : 'bg-zinc-900 hover:bg-zinc-800 border-zinc-700/80 text-zinc-200'
                  }`}
                  title={p.description}
                >
                  <span>{p.icon}</span>
                  <span>{p.name}</span>
                </button>
              );
            })}

          {effectivePlugins
            .filter((p) => p.slot === 'toolbar_button')
            .map((p) => (
              <button
                key={p.id}
                onClick={() => setActiveToolbarPluginId((cur) => (cur === p.id ? null : p.id))}
                className="flex items-center gap-1 text-[11px] bg-zinc-900 hover:bg-zinc-800 border border-zinc-700/80 rounded-lg px-2 py-1 text-zinc-200 whitespace-nowrap"
                title={p.description}
              >
                <span>{p.icon}</span>
                <span>{p.name}</span>
              </button>
            ))}

          <button
            onClick={() => handleInspect(false)}
            className="flex items-center gap-1 text-[11px] bg-indigo-600/20 hover:bg-indigo-600/30 border border-indigo-500/40 rounded-lg px-2 py-1 text-indigo-300 whitespace-nowrap"
            title="透视本次发送给模型的完整提示词上下文"
          >
            <Layers className="w-3 h-3" />
            透视
          </button>
        </div>
        )}
      </div>

      {/* Mobile Portrait Top Tool Drawer (drops down neatly from 1-row header) */}
      {isMobileLayout && showMobileTools && (
        <div className="shrink-0 relative z-30 border-b border-zinc-800 bg-zinc-900/95 backdrop-blur px-3 py-2.5 space-y-2 shadow-xl">
          <div className="grid grid-cols-3 gap-1.5 text-xs">
            <button
              onClick={() => {
                setShowMobileTools(false);
                setShowChatConfig(true);
              }}
              className="flex items-center justify-center gap-1.5 py-2 rounded-xl bg-zinc-950 border border-zinc-800 text-zinc-200"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-indigo-400" /> 对话配置
            </button>
            <button
              onClick={() => {
                setShowMobileTools(false);
                setRightPanel('director');
              }}
              className="flex items-center justify-center gap-1.5 py-2 rounded-xl bg-zinc-950 border border-zinc-800 text-amber-300"
            >
              <Clapperboard className="w-3.5 h-3.5" /> 导演台
            </button>
            <button
              onClick={() => {
                setShowMobileTools(false);
                setRightPanel('status');
              }}
              className="flex items-center justify-center gap-1.5 py-2 rounded-xl bg-zinc-950 border border-zinc-800 text-sky-300"
            >
              <Activity className="w-3.5 h-3.5" /> 状态中心
            </button>
            <button
              onClick={() => {
                setShowMobileTools(false);
                setRightPanel('memory');
              }}
              className="flex items-center justify-center gap-1.5 py-2 rounded-xl bg-zinc-950 border border-zinc-800 text-emerald-300"
            >
              <Brain className="w-3.5 h-3.5" /> 记忆库
            </button>
            <button
              onClick={() => {
                setShowMobileTools(false);
                handleInspect(false);
              }}
              className="flex items-center justify-center gap-1.5 py-2 rounded-xl bg-zinc-950 border border-zinc-800 text-indigo-300"
            >
              <Layers className="w-3.5 h-3.5" /> 提示词透视
            </button>
            <button
              onClick={() => {
                setShowMobileTools(false);
                setFocusMode((v) => !v);
              }}
              className={`flex items-center justify-center gap-1.5 py-2 rounded-xl border ${
                focusMode
                  ? 'bg-fuchsia-600/25 border-fuchsia-500/50 text-fuchsia-200'
                  : 'bg-zinc-950 border-zinc-800 text-zinc-300'
              }`}
            >
              {focusMode ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              {focusMode ? '退出沉浸' : '沉浸模式'}
            </button>
          </div>
          {effectivePlugins.filter((p) => p.slot === 'side_tab' || p.slot === 'toolbar_button').length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1 border-t border-zinc-800/80">
              {effectivePlugins
                .filter((p) => p.slot === 'side_tab' || p.slot === 'toolbar_button')
                .map((p) => (
                  <button
                    key={p.id}
                    onClick={() => {
                      setShowMobileTools(false);
                      if (p.slot === 'side_tab') setRightPanel(`plugin:${p.id}`);
                      else setActiveToolbarPluginId(p.id);
                    }}
                    className="flex items-center gap-1 text-[11px] px-2.5 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-200"
                  >
                    <span>{p.icon}</span>
                    <span>{p.name}</span>
                  </button>
                ))}
            </div>
          )}
        </div>
      )}

      {/* Lowest Layer · Center Display Screen (Messages + Top-Dropdown Companion Overlay) */}
      <div className="relative flex-1 min-h-0 z-10 flex flex-col overflow-hidden">
      {/* Non-blocking Conflict Radar Banner + Background Engine Status Pill */}
      <div className="px-4 sm:px-8 pt-2.5 space-y-1.5">
        {bgStatus &&
          Object.values(bgStatus).some((v) => v.state !== 'idle') && (
            <div className="flex items-center gap-2 flex-wrap text-[11px] px-3 py-1 rounded-lg bg-zinc-900/70 border border-zinc-800/80 text-zinc-400">
              <span className="text-zinc-500">后台引擎：</span>
              {(
                [
                  ['memory', '记忆'],
                  ['clock', '时钟'],
                  ['outline', '大纲'],
                  ['status', '状态'],
                ] as const
              ).map(([k, label]) => {
                const st = bgStatus[k];
                if (!st || st.state === 'idle') return null;
                return (
                  <span
                    key={k}
                    title={st.error || `状态：${st.state}`}
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded ${
                      st.state === 'running'
                        ? 'bg-sky-950/50 text-sky-300'
                        : st.state === 'ok'
                        ? 'bg-emerald-950/40 text-emerald-300'
                        : 'bg-rose-950/50 text-rose-300'
                    }`}
                  >
                    {label}
                    {st.state === 'running' ? ' ⟳' : st.state === 'ok' ? ' ✓' : ' ✗'}
                  </span>
                );
              })}
            </div>
          )}
        <ConflictBanner
          presetId={activePresetId}
          characterId={character.id}
          presets={presets}
          refreshKey={panelRefreshSignal}
          onActionApplied={onRefreshAll}
        />
      </div>

      {/* Messages Area */}
      <div
        ref={scrollAreaRef}
        onScroll={() => {
          const el = scrollAreaRef.current;
          if (!el) return;
          const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
          setShowScrollBottom(dist > 260);
        }}
        className={`relative flex-1 overflow-y-auto overflow-x-hidden ${
          isMobileLayout ? 'px-2.5 py-4 space-y-3.5' : 'px-4 sm:px-8 py-6 space-y-5'
        }`}
      >
        {messages.map((msg, msgIndex) => {
          const isUser = msg.role === 'user';
          const isStreamingThis = streamingMsgId === msg.id;
          const rawContent = isStreamingThis ? streamText : msg.swipes[msg.activeSwipe] ?? '';
          const macroReplaced = applyDisplayMacros(rawContent, character.name, userName);
          // Strip status blocks FIRST when stripStatusInChat is ON, so author HTML regexes render in Status Center instead of bloating chat prose!
          const preCleaned = !showRawText && !isUser && stripStatusInChat
            ? stripStatusBlocksForCleanView(macroReplaced, customStatusTags)
            : macroReplaced;
          // Allow interactive starter/inline UI regexes (e.g. <custom_starter_ui>, <start>) to render in SandboxedHtmlFrame,
          // while skipping <StatusPlaceHolderImpl/> which belongs in Status Center!
          const chatBubbleRegexes = effectiveDisplayRegex.filter(
            (r) => !r.findRegex.includes('StatusPlaceHolderImpl')
          );
          const displayContent = showRawText
            ? rawContent
            : applyDisplayRegex(preCleaned, chatBubbleRegexes, msg.role);
          const isEditing = editingMsgId === msg.id;

          return (
            <div key={msg.id} className={`aether-msg-row aether-chat-stream mx-auto w-full flex flex-col ${isUser ? 'items-end' : 'items-start'}`}>
              <div
                className={`group max-w-3xl w-full rounded-2xl px-5 py-4 border ${
                  isUser
                    ? 'aether-msg-user bg-indigo-950/40 border-indigo-500/25 text-zinc-100'
                    : 'aether-msg-ai bg-zinc-900/90 border-zinc-800 text-zinc-100'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className={`text-xs font-semibold ${isUser ? 'text-indigo-300' : 'text-emerald-300'}`}>
                    {isUser ? userName : character.name}
                  </span>

                  {/* Actions */}
                  <div className="flex items-center gap-1 opacity-75 group-hover:opacity-100 transition-opacity">
                    {!isUser && (
                      <div className="flex items-center gap-0.5 mr-1 bg-zinc-950/80 border border-zinc-800 rounded-lg px-1 py-0.5 text-[11px] text-zinc-400">
                        <button
                          onClick={() => handleSwipeChange(msg, -1)}
                          disabled={msg.activeSwipe === 0 || streaming}
                          className="p-0.5 hover:text-zinc-100 disabled:opacity-30"
                          title="上一版回复"
                        >
                          <ChevronLeft className="w-3.5 h-3.5" />
                        </button>
                        <span className="px-1 font-mono">
                          {msg.activeSwipe + 1}/{msg.swipes.length}
                        </span>
                        <button
                          onClick={() => handleSwipeChange(msg, 1)}
                          disabled={msg.activeSwipe >= msg.swipes.length - 1 || streaming}
                          className="p-0.5 hover:text-zinc-100 disabled:opacity-30"
                          title="下一版回复"
                        >
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleSwipeRegenerate(msg)}
                          disabled={streaming}
                          className="p-0.5 ml-0.5 text-indigo-400 hover:text-indigo-300 disabled:opacity-30"
                          title="重新生成新版本 (Swipe)"
                        >
                          <RefreshCw className="w-3 h-3" />
                        </button>
                      </div>
                    )}

                    <button
                      onClick={() => {
                        setEditingMsgId(msg.id);
                        setEditDraft(msg.swipes[msg.activeSwipe] ?? '');
                      }}
                      className="p-1 rounded hover:bg-zinc-800 text-zinc-400 hover:text-zinc-100"
                      title="编辑楼层"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => handleBranch(msg)}
                      className="p-1 rounded hover:bg-zinc-800 text-zinc-400 hover:text-amber-300"
                      title="从此楼层开启新分支"
                    >
                      <GitBranch className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => handleDeleteMessage(msg, true)}
                      className="p-1 rounded hover:bg-zinc-800 text-zinc-400 hover:text-orange-400"
                      title="回档：删除此楼及之后所有消息"
                    >
                      <Scissors className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => handleDeleteMessage(msg, false)}
                      className="p-1 rounded hover:bg-zinc-800 text-zinc-400 hover:text-rose-400"
                      title="仅删除此楼层"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {isEditing ? (
                  <div className="space-y-2">
                    <textarea
                      value={editDraft}
                      onChange={(e) => setEditDraft(e.target.value)}
                      rows={6}
                      className="w-full bg-zinc-950 border border-zinc-700 rounded-xl p-3 text-sm text-zinc-100 focus:outline-none focus:border-indigo-500"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        onClick={() => setEditingMsgId(null)}
                        className="flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg bg-zinc-800 text-zinc-300 hover:bg-zinc-700"
                      >
                        <X className="w-3.5 h-3.5" /> 取消
                      </button>
                      <button
                        onClick={() => handleSaveEdit(msg)}
                        className="flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg bg-indigo-600 text-white hover:bg-indigo-500"
                      >
                        <Check className="w-3.5 h-3.5" /> 保存
                      </button>
                    </div>
                  </div>
                ) : showRawText ? (
                  <div className="text-[14px] leading-7 whitespace-pre-wrap break-words text-zinc-300 font-mono">
                    {displayContent || (isStreamingThis ? '正在生成...' : '')}
                  </div>
                ) : (
                  <MessageContent
                    text={displayContent || (isStreamingThis ? '正在思考与生成...' : '')}
                    bridgeContext={{
                      chatId: chat.id,
                      characterName: character.name,
                      userName,
                      messages,
                      currentMessageIndex: msgIndex,
                      statData: chatVars,
                      worldbookMeta: wbMeta,
                      presetMeta: (() => {
                        const ap = presets.find((p) => p.id === activePresetId);
                        return ap
                          ? { name: ap.name, temperature: ap.temperature, topP: ap.topP, maxTokens: ap.maxTokens }
                          : null;
                      })(),
                    }}
                  />
                )}
              </div>
            </div>
          );
        })}

        {/* Streaming new assistant message */}
        {streaming && !streamingMsgId && (
          <div className="flex flex-col items-start">
            <div className="max-w-3xl w-full rounded-2xl px-5 py-4 border bg-zinc-900/90 border-indigo-500/40">
              <div className="text-xs font-semibold text-emerald-300 mb-2 flex items-center gap-2">
                {character.name}
                <span className="inline-block w-2 h-2 rounded-full bg-indigo-400 animate-pulse" />
              </div>
              <MessageContent
                text={
                  streamText
                    ? applyDisplayMacros(streamText, character.name, userName)
                    : '正在生成回复...'
                }
              />
            </div>
          </div>
        )}

        <div ref={bottomRef} />
      </div>

      {/* Scroll-to-bottom floating helper when browsing older messages */}
      {showScrollBottom && (
        <div className="relative h-0 flex justify-center pointer-events-none">
          <button
            onClick={() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' })}
            className="pointer-events-auto -translate-y-10 inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-zinc-900/95 hover:bg-indigo-600 border border-zinc-700 text-xs text-zinc-200 hover:text-white shadow-xl transition"
          >
            <ArrowDown className="w-3.5 h-3.5" />
            回到底部
          </button>
        </div>
      )}

      {/* Error Banner */}
      {error && (
        <div className="mx-6 mb-2 px-4 py-2.5 rounded-xl bg-rose-950/60 border border-rose-500/40 text-xs text-rose-200 flex items-center justify-between">
          <span>{error}</span>
          <button onClick={() => setError(null)} className="text-rose-300 hover:text-white ml-3">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Companion Panels: Desktop drops down from top bar covering the middle display screen; Mobile uses full-screen sheet */}
      {rightPanel !== 'none' && (
        <div
          className={
            isMobileLayout
              ? 'fixed inset-0 z-[99999] bg-zinc-950 flex flex-col h-[100dvh] w-screen'
              : 'absolute inset-0 z-20 bg-zinc-950/98 backdrop-blur-md flex flex-col shadow-2xl border-t border-indigo-500/20'
          }
        >
          {isMobileLayout && (
            <div className="shrink-0 flex items-center justify-between px-3 py-2.5 bg-zinc-900 border-b border-zinc-800">
              <button
                onClick={() => setRightPanel('none')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-indigo-600 text-xs font-medium text-zinc-100"
              >
                <ChevronLeft className="w-4 h-4" /> 返回对话
              </button>
              <span className="text-xs font-semibold text-zinc-300">
                {rightPanel === 'status'
                  ? '状态中心'
                  : rightPanel === 'director'
                  ? '导演台'
                  : rightPanel === 'memory'
                  ? '记忆库'
                  : '扩展面板'}
              </span>
              <span className="w-16" />
            </div>
          )}
          <div className="flex-1 min-w-0 min-h-0 overflow-hidden">
            {rightPanel === 'memory' && (
              <MemoryPanel
                chatId={chat.id}
                refreshSignal={panelRefreshSignal}
                onClose={() => setRightPanel('none')}
              />
            )}

            {rightPanel === 'status' && (
              <StatusPanel
                chatId={chat.id}
                lorebooks={lorebooks}
                characters={characters}
                presets={presets}
                isMobileLayout={isMobileLayout}
                refreshSignal={panelRefreshSignal}
                onConfigChanged={(p2) => {
                  setStripStatusInChat(Boolean(p2.status?.enabled && p2.status?.stripFromMainChat));
                  setCustomStatusTags(p2.status?.customExtractTags || []);
                }}
                onClose={() => setRightPanel('none')}
              />
            )}

            {rightPanel === 'director' && (
              <DirectorPanel
                chatId={chat.id}
                refreshSignal={panelRefreshSignal}
                onClose={() => setRightPanel('none')}
              />
            )}

            {rightPanel.startsWith('plugin:') &&
              (() => {
                const pid = rightPanel.slice('plugin:'.length);
                const pl = plugins.find((x) => x.id === pid && x.enabled);
                if (!pl) return null;
                const lastMsg = messages[messages.length - 1];
                return (
                  <div className="h-full flex flex-col bg-zinc-950">
                    <div className="px-4 py-2.5 border-b border-zinc-800 flex items-center justify-between">
                      <div className="text-xs font-semibold text-zinc-100 flex items-center gap-1.5">
                        <span>{pl.icon}</span>
                        <span>{pl.name}</span>
                      </div>
                      <button
                        onClick={() => setRightPanel('none')}
                        className="p-1 rounded hover:bg-zinc-800 text-zinc-400 hover:text-zinc-100"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="flex-1 min-h-0">
                      <PluginFrame
                        plugin={pl}
                        context={{
                          chatId: chat.id,
                          characterName: character.name,
                          userName,
                          messageCount: messages.length,
                          lastMessage: lastMsg ? lastMsg.swipes[lastMsg.activeSwipe] || '' : '',
                          variables: chatVars,
                        }}
                        onSetInput={(txt) => setInput(txt)}
                        onSendMessage={(txt) => handleSend(txt)}
                        onToast={(m) => {
                          setPluginToast(m);
                          setTimeout(() => setPluginToast(null), 3500);
                        }}
                        onStorageSynced={(id, data) => onPluginStorageSynced?.(id, data)}
                      />
                    </div>
                  </div>
                );
              })()}
          </div>
          {!isMobileLayout && (
            <button
              onClick={() => setRightPanel('none')}
              className="shrink-0 w-full py-1.5 border-t border-zinc-800/90 bg-zinc-900/90 hover:bg-zinc-800 text-[11px] text-zinc-400 hover:text-zinc-100 flex items-center justify-center gap-1.5 transition-colors"
              title="向上收起面板，回到对话（或按 Esc）"
            >
              <ChevronUp className="w-3.5 h-3.5" />
              向上收起，返回对话（Esc）
            </button>
          )}
        </div>
      )}
      </div>

      {/* Upper Layer · Compact Bottom Control Bar (Scripts + Quick Replies + Composer) */}
      <div className="relative z-30 shrink-0">
      {/* Sandboxed Script Runtime & Quick Action Bar */}
      <ScriptHost
        chatId={chat.id}
        characterName={character.name}
        userName={userName}
        messages={messages}
        statData={chatVars}
        activePreset={presets.find((p) => p.id === activePresetId) || null}
        presetNames={presets.map((p) => p.name)}
        worldbookMeta={wbMeta}
        globalMuted={scriptsMuted}
        onToggleGlobalMute={(muted) => onToggleScriptsMuted?.(muted)}
        onSlashCommand={(cmd) => {
          const parts = cmd.split('|').map((s) => s.trim()).filter(Boolean);
          for (const part of parts) {
            if (/^\/send\s+/i.test(part)) {
              const text = part.replace(/^\/send\s+/i, '').trim();
              if (text) handleSend(text);
            } else if (/^\/setinput\s+/i.test(part)) {
              setInput(part.replace(/^\/setinput\s+/i, '').trim());
            } else if (/^\/trigger\b/i.test(part)) {
              handleSend('');
            }
          }
        }}
      />

      <div className="aether-composer px-2.5 sm:px-5 py-2 border-t border-zinc-800/80 bg-zinc-900/85 backdrop-blur space-y-1.5 relative">
        {/* Compact Quick Replies & AI Action Strip (Desktop inline; Mobile pops up from [+] button to save vertical height) */}
        {!focusMode && (!isMobileLayout || showMobileComposerMenu) && (
        <div
          className={
            isMobileLayout
              ? 'pb-1.5 border-b border-zinc-800/80 flex items-center gap-1.5 flex-wrap'
              : 'flex items-center gap-1 flex-wrap'
          }
        >
          {quickReplies.map((qr) => (
            <div
              key={qr.id}
              className="group inline-flex items-center rounded-md bg-zinc-900 border border-zinc-800 hover:border-indigo-500/40 overflow-hidden"
            >
              <button
                onClick={() => handleRunQuickReply(qr)}
                disabled={streaming && (qr.actionType || 'send') === 'send'}
                className="px-2 py-0.5 text-[11px] text-zinc-300 hover:text-white disabled:opacity-40"
                title={`[${qr.actionType || 'send'}] ${qr.content}`}
              >
                {qr.label}
              </button>
              <button
                onClick={() => handleDeleteQuickReply(qr.id)}
                className="px-1 py-0.5 text-zinc-500 hover:text-rose-400 opacity-0 group-hover:opacity-100 transition-opacity"
                title="删除此快捷指令"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          ))}

          {addingQr ? (
            <div className="absolute bottom-full left-3 mb-1.5 z-50 flex flex-wrap items-center gap-1.5 bg-zinc-900 border border-zinc-700 rounded-xl px-2.5 py-2 shadow-2xl">
              <select
                value={qrActionType}
                onChange={(e) => setQrActionType(e.target.value as any)}
                className="bg-zinc-950 border border-zinc-800 rounded px-1.5 py-1 text-[11px] text-indigo-200"
              >
                <option value="send">发送文本</option>
                <option value="setinput">填入输入框</option>
                <option value="slash">斜杠命令</option>
                <option value="transport">切换通道</option>
              </select>
              <input
                value={qrLabel}
                onChange={(e) => setQrLabel(e.target.value)}
                placeholder="按钮名"
                className="w-20 bg-zinc-950 border border-zinc-800 rounded px-1.5 py-1 text-[11px] text-zinc-200"
              />
              <input
                value={qrContent}
                onChange={(e) => setQrContent(e.target.value)}
                placeholder={
                  qrActionType === 'transport'
                    ? 'standard / squash / tool_buffer'
                    : qrActionType === 'slash'
                    ? '/send 你好|/trigger'
                    : '指令或文本内容'
                }
                className="w-48 bg-zinc-950 border border-zinc-800 rounded px-1.5 py-1 text-[11px] text-zinc-200"
              />
              <button onClick={handleAddQuickReply} className="text-[11px] px-2.5 py-1 rounded bg-indigo-600 text-white">
                添加
              </button>
              <button onClick={() => setAddingQr(false)} className="text-zinc-400 hover:text-white">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <button
              onClick={() => setAddingQr(true)}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-zinc-900/60 hover:bg-zinc-800 border border-dashed border-zinc-700 text-[11px] text-zinc-400 hover:text-zinc-200"
            >
              <Plus className="w-3 h-3" /> 快捷动作
            </button>
          )}

          <div className="ml-auto flex items-center gap-1">
            {!streaming && (
              <button
                onClick={handleAssistInput}
                disabled={assistingInput}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-[11px] text-amber-200 disabled:opacity-40"
                title="AI 帮答 / 代输入：将输入框里的简短意图（或留空）扩写成一段沉浸的玩家行动与对白"
              >
                <Wand2 className={`w-3 h-3 ${assistingInput ? 'animate-spin' : ''}`} />
                {assistingInput ? '帮答中...' : 'AI 帮答'}
              </button>
            )}
            {canContinue && (
              <button
                onClick={handleContinue}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-[11px] text-emerald-300"
                title="紧接最后一条回复继续生成"
              >
                <FastForward className="w-3 h-3" /> 继续
              </button>
            )}
            {!streaming && (
              <button
                onClick={() => handleSend('')}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-zinc-800 hover:bg-zinc-700 text-[11px] text-zinc-300"
                title="不发用户消息，直接让 AI 发言"
              >
                <Sparkles className="w-3 h-3 text-indigo-400" /> AI 发言
              </button>
            )}
          </div>
        </div>
        )}

        <div className="flex items-end gap-1.5 sm:gap-2">
          {isMobileLayout && !focusMode && (
            <button
              onClick={() => setShowMobileComposerMenu((v) => !v)}
              className={`h-[38px] w-[38px] rounded-xl border flex items-center justify-center shrink-0 transition-colors ${
                showMobileComposerMenu
                  ? 'bg-indigo-600 border-indigo-500 text-white'
                  : 'bg-zinc-950 border-zinc-700/80 text-zinc-300'
              }`}
              title="展开快捷动作 / AI 帮答 / 继续生成"
            >
              {showMobileComposerMenu ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
            </button>
          )}
          <textarea
            id="send_textarea"
            ref={composerRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSend();
              }
            }}
            placeholder={isMobileLayout ? `向 ${character.name} 发送消息...` : `向 ${character.name} 发送消息... (Enter 发送，Shift+Enter 换行；留空回车触发 AI 回复)`}
            rows={1}
            className="flex-1 bg-zinc-950/90 border border-zinc-700/80 rounded-xl px-3 py-2 text-sm text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-indigo-500 resize-y max-h-[220px] leading-snug"
          />
          {streaming ? (
            <button
              onClick={handleStop}
              className="h-[38px] px-3.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-medium flex items-center gap-1.5 shrink-0"
            >
              <Square className="w-3.5 h-3.5" /> 停止
            </button>
          ) : (
            <button
              onClick={() => handleSend()}
              className="h-[38px] px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium flex items-center gap-1.5 shrink-0"
            >
              <Send className="w-3.5 h-3.5" /> 发送
            </button>
          )}
        </div>
      </div>
      </div>

      {showChatConfig && isMobileLayout && (
        <div className="fixed inset-0 z-[99999] flex items-start justify-center p-3 pt-14">
          <div
            onClick={() => setShowChatConfig(false)}
            className="fixed inset-0 bg-black/65 backdrop-blur-[2px]"
          />
          <div className="relative z-10 w-full max-w-md max-h-[80dvh] overflow-y-auto bg-zinc-900 border border-zinc-700 rounded-2xl shadow-2xl p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-zinc-800 pb-2">
              <span className="text-sm font-semibold text-zinc-100">本对话配置</span>
              <button onClick={() => setShowChatConfig(false)} className="p-1 text-zinc-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-[11px] text-zinc-400 mb-1">对话预设</label>
                <select
                  value={activePresetId}
                  onChange={async (e) => {
                    const updated = await api.updateChat(chat.id, { presetId: e.target.value });
                    onChatUpdated(updated);
                  }}
                  className="w-full text-xs bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-2 text-zinc-200"
                >
                  {presets.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">用户人设</label>
                  <select
                    value={activePersonaId}
                    onChange={async (e) => {
                      const updated = await api.updateChat(chat.id, { personaId: e.target.value });
                      onChatUpdated(updated);
                    }}
                    className="w-full text-xs bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-2 text-zinc-200"
                  >
                    {personas.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">发包协议通道</label>
                  <select
                    value={chat.transportMode || 'standard'}
                    onChange={async (e) => {
                      const nextMode = e.target.value as 'standard' | 'squash' | 'tool_buffer';
                      const updated = await api.updateChat(chat.id, { transportMode: nextMode });
                      onChatUpdated(updated);
                    }}
                    className="w-full text-xs bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-2 text-zinc-200"
                  >
                    <option value="standard">标准直连（默认）</option>
                    <option value="squash">压平重组</option>
                    <option value="tool_buffer">工具封装</option>
                  </select>
                </div>
              </div>

              <div>
                <button
                  type="button"
                  onClick={() => setShowLbPicker((v) => !v)}
                  className="w-full flex items-center justify-between text-xs bg-zinc-950 hover:bg-zinc-800/80 border border-zinc-800 rounded-lg px-2.5 py-2 text-zinc-200"
                >
                  <span className="flex items-center gap-1.5">
                    <BookOpen className="w-3.5 h-3.5 text-violet-400" />
                    挂载世界书 ({effectiveLorebookCount})
                  </span>
                  <span className="text-[10px] text-zinc-400">{showLbPicker ? '收起' : '展开'}</span>
                </button>
                {showLbPicker && (
                  <div className="mt-1.5 max-h-40 overflow-y-auto bg-zinc-950 border border-zinc-800 rounded-lg p-1.5 space-y-1">
                    {lorebooks.length === 0 ? (
                      <div className="text-xs text-zinc-500 px-2 py-2 text-center">暂无世界书</div>
                    ) : (
                      lorebooks.map((lb) => {
                        const isGlobal = lb.enabledGlobal;
                        const isChar = charBoundSet.has(lb.id);
                        const isPersona = personaBoundSet.has(lb.id);
                        const isLocked = isGlobal || isChar || isPersona;
                        const checked = isLocked || chat.activeLorebookIds.includes(lb.id);
                        return (
                          <label
                            key={lb.id}
                            className="flex items-center gap-2 px-1.5 py-1 rounded hover:bg-zinc-800 cursor-pointer text-xs text-zinc-200"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={isLocked}
                              onChange={() => toggleChatLorebook(lb.id)}
                              className="accent-violet-500"
                            />
                            <span className="truncate flex-1">{lb.name}</span>
                            {isGlobal && <span className="text-[10px] px-1 rounded bg-emerald-500/20 text-emerald-300">全局</span>}
                            {isChar && <span className="text-[10px] px-1 rounded bg-indigo-500/20 text-indigo-300">角色</span>}
                            {isPersona && <span className="text-[10px] px-1 rounded bg-sky-500/20 text-sky-300">人设</span>}
                          </label>
                        );
                      })
                    )}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-zinc-800">
                <button
                  onClick={() => setShowRawText((v) => !v)}
                  className="flex items-center justify-center gap-1 text-xs bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 rounded-lg py-2 text-zinc-300"
                >
                  {showRawText ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  {showRawText ? '当前：原文' : '当前：渲染'}
                </button>
                <button
                  onClick={() => {
                    setShowChatConfig(false);
                    handleInspect(false);
                  }}
                  className="flex items-center justify-center gap-1 text-xs bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 rounded-lg py-2 text-zinc-300"
                >
                  <Layers className="w-3.5 h-3.5 text-indigo-400" />
                  提示词透视
                </button>
                <label className="flex items-center justify-center gap-1 text-xs bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 rounded-lg py-2 text-zinc-300 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  导入 .jsonl
                  <input
                    type="file"
                    accept=".jsonl"
                    className="hidden"
                    onChange={(e) => handleImportJsonl(e.target.files?.[0])}
                  />
                </label>
                <a
                  href={`/api/chats/${chat.id}/export-jsonl`}
                  className="flex items-center justify-center gap-1 text-xs bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 rounded-lg py-2 text-zinc-300"
                >
                  <Download className="w-3.5 h-3.5" />
                  导出 .jsonl
                </a>
              </div>
            </div>
          </div>
        </div>
      )}

      {showInspector && (
        <PromptInspector
          data={inspectorData}
          loading={inspectorLoading}
          onClose={() => setShowInspector(false)}
          onRunWithAiCurator={() => handleInspect(true)}
        />
      )}
      </div>

      {/* Floating Widget Plugins (Desktop-Pet Style) */}
      <FloatingPluginDock
        plugins={effectivePlugins.filter((p) => p.slot === 'floating_widget')}
        context={{
          chatId: chat.id,
          characterName: character.name,
          userName,
          messageCount: messages.length,
          lastMessage: messages.length > 0 ? messages[messages.length - 1].swipes[messages[messages.length - 1].activeSwipe] || '' : '',
          variables: chatVars,
        }}
        onSetInput={(txt) => setInput(txt)}
        onSendMessage={(txt) => handleSend(txt)}
        onToast={(m) => {
          setPluginToast(m);
          setTimeout(() => setPluginToast(null), 3500);
        }}
        onStorageSynced={(id, data) => onPluginStorageSynced?.(id, data)}
      />

      {/* Toolbar Button Plugin Modal */}
      {activeToolbarPluginId &&
        (() => {
          const pl = plugins.find((x) => x.id === activeToolbarPluginId && x.enabled);
          if (!pl) return null;
          const lastMsg = messages[messages.length - 1];
          return (
            <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
              <div className="w-full max-w-lg h-[480px] bg-zinc-950 border border-zinc-700 rounded-2xl shadow-2xl overflow-hidden flex flex-col">
                <div className="px-4 py-2.5 bg-zinc-900 border-b border-zinc-800 flex items-center justify-between">
                  <span className="text-xs font-semibold text-zinc-100 flex items-center gap-1.5">
                    <span>{pl.icon}</span>
                    <span>{pl.name}</span>
                  </span>
                  <button
                    onClick={() => setActiveToolbarPluginId(null)}
                    className="p-1 rounded hover:bg-zinc-800 text-zinc-400 hover:text-zinc-100"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="flex-1 min-h-0">
                  <PluginFrame
                    plugin={pl}
                    context={{
                      chatId: chat.id,
                      characterName: character.name,
                      userName,
                      messageCount: messages.length,
                      lastMessage: lastMsg ? lastMsg.swipes[lastMsg.activeSwipe] || '' : '',
                      variables: chatVars,
                    }}
                    onSetInput={(txt) => {
                      setInput(txt);
                      setActiveToolbarPluginId(null);
                    }}
                    onSendMessage={(txt) => {
                      handleSend(txt);
                      setActiveToolbarPluginId(null);
                    }}
                    onToast={(m) => {
                      setPluginToast(m);
                      setTimeout(() => setPluginToast(null), 3500);
                    }}
                    onStorageSynced={(id, data) => onPluginStorageSynced?.(id, data)}
                  />
                </div>
              </div>
            </div>
          );
        })()}

      {/* Plugin Toast Notification */}
      {pluginToast && (
        <div className="fixed top-4 right-6 z-50 px-3.5 py-2 rounded-xl bg-zinc-900/95 border border-emerald-500/50 text-xs text-emerald-200 shadow-xl">
          {pluginToast}
        </div>
      )}
    </div>
  );
};
