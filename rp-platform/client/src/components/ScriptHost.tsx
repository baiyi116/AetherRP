import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Code2, ShieldOff, Terminal, ChevronDown, ChevronUp, Play } from 'lucide-react';
import type { ChatMessage, Preset, ScriptItem } from '../types';
import { api } from '../api';
import {
  buildTavernBridgeHeadScript,
  formatMessagesForTavernBridge,
  formatPresetForTavernBridge,
  type TavernBridgePresetData,
} from '../utils/tavernBridge';

interface ScriptHostProps {
  chatId: string;
  characterName?: string;
  userName?: string;
  messages: ChatMessage[];
  statData?: Record<string, any>;
  activePreset?: Preset | null;
  presetNames?: string[];
  worldbookMeta?: { primary: string | null; additional: string[]; chatBookName: string | null };
  onSlashCommand?: (cmd: string) => void;
  globalMuted: boolean;
  onToggleGlobalMute: (muted: boolean) => void;
}

interface ScriptLogEntry {
  id: string;
  scriptName: string;
  level: 'log' | 'warn' | 'error' | 'toast';
  text: string;
  time: string;
}

function buildScriptSandboxDoc(
  script: ScriptItem,
  chatId: string,
  characterName: string,
  userName: string,
  messages: ChatMessage[],
  statData: Record<string, any>,
  presetData: TavernBridgePresetData | null,
  presetNames: string[],
  worldbookMeta?: { primary: string | null; additional: string[]; chatBookName: string | null }
): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const bridgeMsgs = formatMessagesForTavernBridge(messages, characterName, userName, statData || {});
  const headScript = buildTavernBridgeHeadScript({
    origin,
    chatId,
    characterName,
    userName,
    statData: statData || {},
    messages: bridgeMsgs,
    scriptId: script.id,
    scriptName: script.name,
    scriptData: script.data || {},
    worldbookMeta,
    presetData,
    presetNames,
  });

  const rawCode = script.content || '';
  // Only treat as HTML document if it actually STARTS with an HTML tag (prevents JS files containing HTML template strings like 5MB 狐神抚 from being dumped as plain text!)
  const isHtmlDoc = /^\s*(?:<!doctype\s+html|<html[\s>]|<head[\s>]|<body[\s>]|<style[\s>]|<script[\s>])/i.test(rawCode);
  const isEsModule = !isHtmlDoc && /^\s*(?:import|export)\s/m.test(rawCode);
  const safeJsCode = rawCode.replace(/<\/script>/gi, '<\\/script>');

  if (isHtmlDoc) {
    return `<!doctype html><html><head><meta charset="utf-8">${headScript}</head><body>${rawCode}</body></html>`;
  }

  return `<!doctype html><html><head><meta charset="utf-8">${headScript}</head><body><script${
    isEsModule ? ' type="module"' : ''
  }>\n${safeJsCode}\n</script></body></html>`;
}

export const ScriptHost: React.FC<ScriptHostProps> = ({
  chatId,
  characterName = 'Character',
  userName = 'User',
  messages,
  statData = {},
  activePreset = null,
  presetNames = [],
  worldbookMeta,
  onSlashCommand,
  globalMuted,
  onToggleGlobalMute,
}) => {
  const [scripts, setScripts] = useState<ScriptItem[]>([]);
  const [logs, setLogs] = useState<ScriptLogEntry[]>([]);
  const [showLogs, setShowLogs] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const iframeRefs = useRef<Record<string, HTMLIFrameElement | null>>({});

  // Keep refs of live data so memoized srcDocs don't reload iframes on every chat/preset update
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const statDataRef = useRef(statData);
  statDataRef.current = statData;
  const presetData = useMemo(() => formatPresetForTavernBridge(activePreset), [activePreset]);
  const presetDataRef = useRef(presetData);
  presetDataRef.current = presetData;
  const presetNamesRef = useRef(presetNames);
  presetNamesRef.current = presetNames;
  const wbMetaRef = useRef(worldbookMeta);
  wbMetaRef.current = worldbookMeta;

  useEffect(() => {
    let cancelled = false;
    api
      .getChatScripts(chatId)
      .then((res) => {
        if (!cancelled) {
          setScripts(res.globalDisabled ? [] : res.scripts);
        }
      })
      .catch(() => {
        if (!cancelled) setScripts([]);
      });
    return () => {
      cancelled = true;
    };
  }, [chatId, globalMuted, activePreset?.id]);

  // Clean up any parent-DOM floating pet / dock widgets injected by preset scripts when muted or unmounted
  useEffect(() => {
    const cleanupInjectedUi = () => {
      try {
        for (const id of ['ss-float-bubble', 'xh-dock', 'ss-panel-overlay', 'ss-control-panel', 'ss-control-panel-anchor', 'ss-auto-debug-panel']) {
          document.getElementById(id)?.remove();
        }
      } catch {
        // ignore
      }
    };
    if (globalMuted || scripts.length === 0) {
      cleanupInjectedUi();
    }
    return cleanupInjectedUi;
  }, [globalMuted, scripts.length, chatId]);

  // Memoize srcDoc per (script.id, script.updatedAt, chatId) so heavy preset scripts (e.g. 5MB 狐神抚) never reload on message/toggle updates!
  const scriptDocs = useMemo(() => {
    const map: Record<string, string> = {};
    for (const s of scripts) {
      map[s.id] = buildScriptSandboxDoc(
        s,
        chatId,
        characterName,
        userName,
        messagesRef.current,
        statDataRef.current,
        presetDataRef.current,
        presetNamesRef.current,
        wbMetaRef.current
      );
    }
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scripts, chatId, characterName, userName]);

  // Listen for sandboxed script postMessages
  useEffect(() => {
    const handler = (ev: MessageEvent) => {
      const d = ev.data;
      if (!d || typeof d !== 'object') return;
      if (d.type === 'aether-slash' && typeof d.command === 'string' && d.scriptId) {
        onSlashCommand?.(d.command);
      } else if (d.type === 'aether-script-log' && d.scriptName) {
        setLogs((prev) => [
          ...prev.slice(-49),
          {
            id: `${Date.now()}_${Math.random()}`,
            scriptName: String(d.scriptName),
            level: d.level || 'log',
            text: String(d.text || ''),
            time: new Date().toLocaleTimeString(),
          },
        ]);
      } else if (d.type === 'aether-script-toast' && d.text) {
        setToast(`[${d.scriptName || '脚本'}] ${d.text}`);
        setTimeout(() => setToast(null), 4000);
      }
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, [onSlashCommand]);

  // Broadcast live message, variable, preset & worldbook updates to running script iframes
  useEffect(() => {
    if (globalMuted || scripts.length === 0) return;
    const bridgeMsgs = formatMessagesForTavernBridge(messages, characterName, userName, statData || {});
    const payload = {
      type: 'aether:th-sync',
      event: 'message_received',
      messages: bridgeMsgs,
      statData,
      presetData,
      presetNames,
      worldbookMeta,
    };
    for (const s of scripts) {
      iframeRefs.current[s.id]?.contentWindow?.postMessage(payload, '*');
    }
  }, [messages, statData, presetData, presetNames, worldbookMeta, characterName, userName, globalMuted, scripts]);

  const actionButtons = useMemo(() => {
    const list: Array<{ scriptId: string; scriptName: string; buttonName: string }> = [];
    for (const s of scripts) {
      if (!s.buttonsEnabled) continue;
      for (const b of s.buttons || []) {
        if (b.visible) {
          list.push({ scriptId: s.id, scriptName: s.name, buttonName: b.name });
        }
      }
    }
    return list;
  }, [scripts]);

  const handleTriggerButton = (scriptId: string, buttonName: string) => {
    iframeRefs.current[scriptId]?.contentWindow?.postMessage(
      { type: 'aether-script-button', buttonName },
      '*'
    );
  };

  if (globalMuted) {
    return (
      <div className="px-4 py-1 bg-amber-950/30 border-t border-amber-800/40 flex items-center justify-between text-[11px] text-amber-300">
        <span className="flex items-center gap-1.5">
          <ShieldOff className="w-3.5 h-3.5" />
          脚本模块已全局静音（写卡/纯净模式）
        </span>
        <button
          onClick={() => onToggleGlobalMute(false)}
          className="px-2 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 transition"
        >
          恢复运行
        </button>
      </div>
    );
  }

  if (scripts.length === 0) return null;

  return (
    <div className="border-t border-zinc-800/70 bg-zinc-900/50">
      {/* Hidden sandboxed iframes for active scripts */}
      <div className="hidden" aria-hidden="true">
        {scripts.map((s) => (
          <iframe
            key={`${chatId}_${s.id}_${s.updatedAt}`}
            ref={(el) => {
              iframeRefs.current[s.id] = el;
            }}
            title={`script-${s.name}`}
            sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-popups allow-downloads"
            srcDoc={scriptDocs[s.id] || ''}
          />
        ))}
      </div>

      {/* Compact Script Action Bar */}
      <div className="px-4 py-1.5 flex items-center justify-between gap-2 text-[11px] text-zinc-400">
        <div className="flex items-center gap-1.5 flex-wrap min-w-0">
          <span className="inline-flex items-center gap-1 text-violet-300 font-medium shrink-0">
            <Code2 className="w-3.5 h-3.5" />
            运行中脚本 ({scripts.length})
          </span>
          {actionButtons.map((btn) => (
            <button
              key={`${btn.scriptId}_${btn.buttonName}`}
              onClick={() => handleTriggerButton(btn.scriptId, btn.buttonName)}
              title={`来自脚本：${btn.scriptName}`}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-zinc-800 hover:bg-violet-600/30 border border-zinc-700/80 text-zinc-200 transition"
            >
              <Play className="w-2.5 h-2.5 text-violet-300" />
              {btn.buttonName}
            </button>
          ))}
          {toast && <span className="text-emerald-300 truncate max-w-xs">{toast}</span>}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={() => setShowLogs((v) => !v)}
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200"
          >
            <Terminal className="w-3 h-3" />
            日志 ({logs.length})
            {showLogs ? <ChevronDown className="w-3 h-3" /> : <ChevronUp className="w-3 h-3" />}
          </button>
          <button
            onClick={() => onToggleGlobalMute(true)}
            title="一键静音所有脚本（适合编写角色卡）"
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-amber-500/20 text-zinc-400 hover:text-amber-300"
          >
            <ShieldOff className="w-3 h-3" />
            静音
          </button>
        </div>
      </div>

      {showLogs && (
        <div className="max-h-32 overflow-y-auto px-4 py-1.5 border-t border-zinc-800/70 bg-zinc-950/90 font-mono text-[11px] space-y-0.5">
          {logs.length === 0 ? (
            <div className="text-zinc-500">暂无脚本控制台输出。</div>
          ) : (
            logs.map((l) => (
              <div
                key={l.id}
                className={
                  l.level === 'error'
                    ? 'text-red-400'
                    : l.level === 'warn'
                    ? 'text-amber-300'
                    : 'text-zinc-300'
                }
              >
                <span className="text-zinc-500">[{l.time}]</span>{' '}
                <span className="text-violet-400">[{l.scriptName}]</span> {l.text}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};
