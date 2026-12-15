import React, { useEffect, useMemo, useRef, useState } from 'react';
import { GripHorizontal, Maximize2, Minimize2 } from 'lucide-react';
import type { ChatMessage } from '../types';
import { buildTavernBridgeHeadScript, formatMessagesForTavernBridge } from '../utils/tavernBridge';

interface Props {
  html: string;
  data?: Record<string, any> | null;
  statData?: Record<string, any> | null;
  chatId?: string;
  characterName?: string;
  userName?: string;
  messages?: ChatMessage[];
  currentMessageIndex?: number;
  worldbookMeta?: { primary: string | null; additional: string[]; chatBookName: string | null };
  presetMeta?: { name: string; temperature: number; topP: number; maxTokens: number } | null;
  minHeight?: number;
  defaultHeight?: number;
  title?: string;
}

/**
 * Shared Sandboxed HTML/CSS/JS Frame for both:
 * 1) Independent Status Center panels (22KB~164KB author status bars)
 * 2) Inline interactive starter UIs in chat messages (e.g. 主播模拟器创角页, 深渊协奏曲, 破产大小姐)
 */
export const SandboxedHtmlFrame: React.FC<Props> = ({
  html,
  data,
  statData,
  chatId = '',
  characterName = 'Character',
  userName = 'User',
  messages = [],
  currentMessageIndex,
  worldbookMeta,
  presetMeta,
  minHeight = 180,
  defaultHeight = 360,
  title = '沙盒界面渲染',
}) => {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [height, setHeight] = useState(defaultHeight);
  const [manualHeight, setManualHeight] = useState(false);
  const [expanded, setExpanded] = useState(false);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const initialStatRef = useRef(statData);
  const initialMsgsRef = useRef(messages);

  // Build srcDoc only when html or chatId changes (live variable/message updates flow via postMessage so form inputs aren't wiped!)
  const srcDoc = useMemo(() => {
    const hasFullDoc = /<html\b|<!doctype\b/i.test(html);
    const bridgeMsgs = formatMessagesForTavernBridge(
      initialMsgsRef.current,
      characterName,
      userName,
      initialStatRef.current || {}
    );
    const headShimScript = buildTavernBridgeHeadScript({
      origin,
      chatId,
      characterName,
      userName,
      statusData: data || {},
      statData: initialStatRef.current || {},
      messages: bridgeMsgs,
      currentMessageIndex,
      worldbookMeta,
      presetMeta,
    });

    const resizeScript = `<script>
    function reportHeight() {
      var h = Math.max(
        document.body ? document.body.scrollHeight : 260,
        document.documentElement ? document.documentElement.scrollHeight : 260,
        ${minHeight}
      );
      window.parent.postMessage({ type: 'aether:resize', height: Math.min(h + 24, 960) }, '*');
    }
    window.addEventListener('load', reportHeight);
    if (typeof ResizeObserver !== 'undefined') {
      new ResizeObserver(reportHeight).observe(document.documentElement);
    }
    setTimeout(reportHeight, 150);
    setTimeout(reportHeight, 650);
  </script>`;

    if (hasFullDoc) {
      let doc = /<head\b[^>]*>/i.test(html)
        ? html.replace(/<head\b[^>]*>/i, (m) => `${m}${headShimScript}`)
        : `${headShimScript}${html}`;
      return /<\/body>/i.test(doc) ? doc.replace(/<\/body>/i, `${resizeScript}</body>`) : `${doc}${resizeScript}`;
    }
    return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
${headShimScript}
<style>
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 10px;
    background: transparent;
    color: #e4e4e7;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", sans-serif;
    font-size: 13px;
    line-height: 1.65;
  }
  details { border: 1px solid #27272a; border-radius: 10px; padding: 8px 12px; background: rgba(9,9,11,0.7); }
  summary { cursor: pointer; font-weight: 600; }
  table { width: 100%; border-collapse: collapse; margin-top: 6px; }
  th, td { border: 1px solid #27272a; padding: 5px 8px; text-align: left; }
</style>
</head>
<body>${html}${resizeScript}</body>
</html>`;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [html, chatId, origin, minHeight]);

  // Push live statData, message & worldbook metadata updates into iframe without reloading it
  useEffect(() => {
    const bridgeMsgs = formatMessagesForTavernBridge(messages, characterName, userName, statData || {});
    iframeRef.current?.contentWindow?.postMessage(
      { type: 'aether:th-sync', statData: statData || {}, messages: bridgeMsgs, worldbookMeta },
      '*'
    );
  }, [statData, messages, characterName, userName, worldbookMeta]);

  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (e.source !== iframeRef.current?.contentWindow) return;
      if (e.data?.type === 'aether:resize' && typeof e.data.height === 'number' && !manualHeight && !expanded) {
        setHeight(Math.max(minHeight, e.data.height));
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [manualHeight, expanded, minHeight]);

  const startVerticalResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startY = e.clientY;
    const startH = height;
    setManualHeight(true);

    const onMove = (ev: MouseEvent) => {
      const nextH = Math.max(140, Math.min(1400, startH + (ev.clientY - startY)));
      setHeight(nextH);
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const displayHeight = expanded ? Math.max(height, 720) : height;

  return (
    <div className="relative rounded-xl border border-zinc-800 bg-zinc-950/80 overflow-hidden">
      <iframe
        ref={iframeRef}
        srcDoc={srcDoc}
        sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-popups allow-downloads"
        style={{ height: `${displayHeight}px` }}
        className="w-full block bg-transparent"
        title={title}
      />
      {/* Bottom drag-to-resize height bar */}
      <div className="flex items-center justify-between px-2.5 py-1 bg-zinc-900/90 border-t border-zinc-800/80 text-[10px] text-zinc-500 select-none">
        <div
          onMouseDown={startVerticalResize}
          className="flex-1 flex items-center justify-center gap-1 cursor-ns-resize hover:text-zinc-300 py-0.5"
          title="上下拖拽调节高度"
        >
          <GripHorizontal className="w-3.5 h-3.5" />
          <span>拖拽调节高度 ({Math.round(displayHeight)}px)</span>
        </div>
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="p-0.5 rounded hover:bg-zinc-800 text-zinc-400 hover:text-zinc-100"
          title={expanded ? '恢复自适应高度' : '放大高度'}
        >
          {expanded ? <Minimize2 className="w-3 h-3" /> : <Maximize2 className="w-3 h-3" />}
        </button>
      </div>
    </div>
  );
};
