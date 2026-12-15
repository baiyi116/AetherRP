import React, { useEffect, useMemo, useRef } from 'react';
import type { PluginItem } from '../types';
import { api } from '../api';

export interface PluginRuntimeContext {
  chatId: string;
  characterName: string;
  userName: string;
  messageCount: number;
  lastMessage: string;
  variables?: Record<string, any>;
}

interface PluginFrameProps {
  plugin: PluginItem;
  context: PluginRuntimeContext;
  onSetInput?: (text: string) => void;
  onSendMessage?: (text: string) => void;
  onToast?: (msg: string) => void;
  onStorageSynced?: (pluginId: string, storageData: Record<string, any>) => void;
  className?: string;
}

function buildPluginDoc(plugin: PluginItem, ctx: PluginRuntimeContext): string {
  const safePluginId = JSON.stringify(plugin.id);
  const safePerms = JSON.stringify(plugin.permissions || []);
  const safeCtx = JSON.stringify(ctx).replace(/<\/script>/gi, '<\\/script>');
  const safeStorage = JSON.stringify(plugin.storageData || {}).replace(/<\/script>/gi, '<\\/script>');

  const sdkScript = `<script>
(function(){
  const PLUGIN_ID = ${safePluginId};
  const PERMS = new Set(${safePerms});
  let __ctx = ${safeCtx};
  let __storage = ${safeStorage};
  const __listeners = new Map();

  function post(type, payload) {
    try { window.parent.postMessage({ type, pluginId: PLUGIN_ID, ...payload }, '*'); } catch {}
  }

  function emit(ev, data) {
    const set = __listeners.get(ev);
    if (!set) return;
    for (const fn of Array.from(set)) {
      try { fn(data); } catch (e) { console.error(e); }
    }
  }

  window.AetherSDK = {
    version: '1.0.0',
    pluginId: PLUGIN_ID,
    hasPermission: (p) => PERMS.has(p),
    getContext: () => {
      const out = PERMS.has('read_chat') ? JSON.parse(JSON.stringify(__ctx)) : {};
      if (!PERMS.has('read_variables')) delete out.variables;
      else if (!PERMS.has('read_chat')) out.variables = JSON.parse(JSON.stringify(__ctx.variables || {}));
      return out;
    },
    getVariables: () => (PERMS.has('read_variables') ? JSON.parse(JSON.stringify(__ctx.variables || {})) : {}),
    setInput: (text) => {
      if (!PERMS.has('set_input')) return console.warn('[AetherSDK] Missing set_input permission');
      post('aether-plugin-set-input', { text: String(text ?? '') });
    },
    sendMessage: (text) => {
      if (!PERMS.has('send_message')) return console.warn('[AetherSDK] Missing send_message permission');
      post('aether-plugin-send-message', { text: String(text ?? '') });
    },
    showToast: (text) => {
      post('aether-plugin-toast', { text: String(text ?? '') });
    },
    storage: {
      get: (key) => (PERMS.has('storage') ? __storage[key] : undefined),
      getAll: () => (PERMS.has('storage') ? JSON.parse(JSON.stringify(__storage)) : {}),
      set: (key, value) => {
        if (!PERMS.has('storage')) return console.warn('[AetherSDK] Missing storage permission');
        __storage[key] = value;
        post('aether-plugin-storage-set', { key: String(key), value });
      },
    },
    on: (event, fn) => {
      if (!__listeners.has(event)) __listeners.set(event, new Set());
      __listeners.get(event).add(fn);
      return () => __listeners.get(event)?.delete(fn);
    },
  };

  window.addEventListener('message', function(e) {
    const d = e.data;
    if (!d || typeof d !== 'object') return;
    if (d.type === 'aether-plugin-context-update' && d.context) {
      __ctx = d.context;
      emit('chat_updated', __ctx);
    }
  });
})();
</script>`;

  const raw = plugin.htmlContent || '';
  if (/<head[\s>]/i.test(raw)) {
    return raw.replace(/<head([^>]*)>/i, `<head$1>${sdkScript}`);
  }
  if (/<html[\s>]/i.test(raw)) {
    return raw.replace(/<html([^>]*)>/i, `<html$1><head>${sdkScript}</head>`);
  }
  return `<!doctype html><html><head><meta charset="utf-8">${sdkScript}</head><body>${raw}</body></html>`;
}

export const PluginFrame: React.FC<PluginFrameProps> = ({
  plugin,
  context,
  onSetInput,
  onSendMessage,
  onToast,
  onStorageSynced,
  className = 'w-full h-full border-0',
}) => {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const initialCtxRef = useRef(context);

  // Build srcDoc only when plugin source/permissions change (context updates go via postMessage so state isn't lost!)
  const srcDoc = useMemo(
    () => buildPluginDoc(plugin, initialCtxRef.current),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [plugin.id, plugin.htmlContent, plugin.updatedAt]
  );

  // Push live chat context updates without reloading iframe
  useEffect(() => {
    iframeRef.current?.contentWindow?.postMessage(
      { type: 'aether-plugin-context-update', context },
      '*'
    );
  }, [context.chatId, context.characterName, context.userName, context.messageCount, context.lastMessage, context.variables]);

  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      const d = e.data;
      if (!d || typeof d !== 'object' || d.pluginId !== plugin.id) return;
      if (d.type === 'aether-plugin-set-input' && typeof d.text === 'string') {
        onSetInput?.(d.text);
      } else if (d.type === 'aether-plugin-send-message' && typeof d.text === 'string' && d.text.trim()) {
        onSendMessage?.(d.text.trim());
      } else if (d.type === 'aether-plugin-toast' && typeof d.text === 'string') {
        onToast?.(`[${plugin.name}] ${d.text}`);
      } else if (d.type === 'aether-plugin-storage-set' && typeof d.key === 'string') {
        api
          .setPluginStorage(plugin.id, d.key, d.value)
          .then((res) => onStorageSynced?.(plugin.id, res.storageData))
          .catch(() => {});
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [plugin.id, plugin.name, onSetInput, onSendMessage, onToast, onStorageSynced]);

  return (
    <iframe
      ref={iframeRef}
      title={`plugin-${plugin.name}`}
      sandbox="allow-scripts"
      srcDoc={srcDoc}
      className={className}
    />
  );
};
