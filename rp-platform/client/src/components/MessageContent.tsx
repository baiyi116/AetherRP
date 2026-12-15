import React, { useState } from 'react';
import { Brain, ChevronDown, ChevronRight } from 'lucide-react';
import type { ChatMessage } from '../types';
import { SandboxedHtmlFrame } from './SandboxedHtmlFrame';

export interface MessageBridgeContext {
  chatId: string;
  characterName: string;
  userName: string;
  messages: ChatMessage[];
  currentMessageIndex: number;
  statData: Record<string, any>;
  worldbookMeta?: { primary: string | null; additional: string[]; chatBookName: string | null };
  presetMeta?: { name: string; temperature: number; topP: number; maxTokens: number } | null;
}

interface Props {
  text: string;
  bridgeContext?: MessageBridgeContext;
}

interface Segment {
  type: 'think' | 'text' | 'iframe';
  tagName?: string;
  content: string;
  closed?: boolean;
}

function splitThinkSegments(raw: string): Segment[] {
  const segments: Segment[] = [];
  let working = raw;

  // 1) Handle orphan closing think tag at the beginning (common when ST presets use prefill):
  // e.g. "【思考摘要】...\n</think_fox~>\n<content>..."
  const orphanCloseRe = /^([\s\S]*?)<\/(think(?:ing|_[^>\s]*)?|thought|draft)>/i;
  const openBeforeCloseRe = /<(think(?:ing|_[^>\s]*)?|thought|draft)\b[^>]*>/i;
  const orphanMatch = working.match(orphanCloseRe);
  if (orphanMatch && !openBeforeCloseRe.test(orphanMatch[1])) {
    const thinkContent = orphanMatch[1].trim();
    if (thinkContent) {
      segments.push({ type: 'think', tagName: orphanMatch[2], content: thinkContent, closed: true });
    }
    working = working.slice(orphanMatch[0].length);
  }

  // 2) Standard paired or streaming-unclosed <think...>...</think...> / <draft>...</draft>
  // Resilient matching:
  // - Accepts mismatched closing think tags (e.g. <think_fox~> closed by </think>)
  // - Stops unclosed think blocks right before <content> so story prose is NEVER swallowed!
  const regex =
    /<(think(?:ing|_[^>\s]*)?|thought|draft)\b[^>]*>([\s\S]*?)(<\/(?:think(?:ing|_[^>\s]*)?|thought|draft)>|(?=<content\b)|$)/gi;
  let lastIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(working)) !== null) {
    if (match.index > lastIdx) {
      const before = working.slice(lastIdx, match.index);
      if (before.trim()) segments.push({ type: 'text', content: before });
    }
    const tagName = match[1];
    const thinkContent = match[2] || '';
    const closer = match[3] || '';
    const closed = closer.startsWith('</') || working.slice(regex.lastIndex).startsWith('<content');
    if (thinkContent.trim() || !closed) {
      segments.push({ type: 'think', tagName, content: thinkContent.trim(), closed });
    }
    lastIdx = regex.lastIndex;
  }

  if (lastIdx < working.length) {
    const rest = working.slice(lastIdx);
    if (rest.trim() || segments.length === 0) {
      segments.push({ type: 'text', content: rest });
    }
  }
  return segments;
}

function sanitizeHtml(html: string): string {
  return html
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/<iframe\b[\s\S]*?<\/iframe>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript:/gi, '');
}

function stripHarmlessRpTags(text: string): string {
  return text
    .replace(/<\/?(?:content|fox|start|end|story|narrative|body_text)>/gi, '')
    .replace(/<ft_clock\b[^>]*\/?>/gi, '');
}

function convertInlineMarkdownToHtml(text: string): string {
  return text
    .replace(/\*\*([^*\n]+?)\*\*/g, '<strong class="font-semibold text-zinc-50">$1</strong>')
    .replace(/(?<!\*)\*([^*\n]+?)\*(?!\*)/g, '<em class="italic text-zinc-300/90">$1</em>')
    .replace(
      /`([^`\n]+?)`/g,
      '<code class="px-1.5 py-0.5 rounded bg-zinc-800 text-indigo-200 font-mono text-[13px]">$1</code>'
    );
}

function renderInlineMarkdown(line: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const tokenRe = /(\*\*[^*\n]+?\*\*|\*[^*\n]+?\*|`[^`\n]+?`)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let key = 0;

  while ((m = tokenRe.exec(line)) !== null) {
    if (m.index > last) {
      nodes.push(line.slice(last, m.index));
    }
    const tok = m[0];
    if (tok.startsWith('**') && tok.endsWith('**')) {
      nodes.push(
        <strong key={key++} className="font-semibold text-zinc-50">
          {tok.slice(2, -2)}
        </strong>
      );
    } else if (tok.startsWith('*') && tok.endsWith('*')) {
      nodes.push(
        <em key={key++} className="italic text-zinc-300/90">
          {tok.slice(1, -1)}
        </em>
      );
    } else if (tok.startsWith('`') && tok.endsWith('`')) {
      nodes.push(
        <code key={key++} className="px-1.5 py-0.5 rounded bg-zinc-800 text-indigo-200 font-mono text-[13px]">
          {tok.slice(1, -1)}
        </code>
      );
    }
    last = tokenRe.lastIndex;
  }
  if (last < line.length) nodes.push(line.slice(last));
  return nodes;
}

function renderPureMarkdown(content: string, keyPrefix: string): React.ReactNode {
  const lines = content.split(/\r?\n/);
  const elements: React.ReactNode[] = [];
  let inCode = false;
  let codeBuf: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (line.trim().startsWith('```')) {
      if (!inCode) {
        inCode = true;
        codeBuf = [];
      } else {
        inCode = false;
        elements.push(
          <pre
            key={`${keyPrefix}-code-${i}`}
            className="my-2 p-3 rounded-xl bg-zinc-950 border border-zinc-800 overflow-x-auto text-xs font-mono text-zinc-300"
          >
            {codeBuf.join('\n')}
          </pre>
        );
      }
      continue;
    }

    if (inCode) {
      codeBuf.push(line);
      continue;
    }

    const trimmed = line.trim();
    if (!trimmed) {
      elements.push(<div key={`${keyPrefix}-sp-${i}`} className="h-2" />);
      continue;
    }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      elements.push(<hr key={`${keyPrefix}-hr-${i}`} className="my-3 border-zinc-800" />);
      continue;
    }
    if (trimmed.startsWith('> ')) {
      elements.push(
        <blockquote
          key={`${keyPrefix}-bq-${i}`}
          className="my-1.5 pl-3 border-l-2 border-indigo-500/50 text-zinc-300 italic"
        >
          {renderInlineMarkdown(trimmed.slice(2))}
        </blockquote>
      );
      continue;
    }
    const headingMatch = trimmed.match(/^(#{1,3})\s+(.*)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const cls =
        level === 1
          ? 'text-lg font-bold text-zinc-100 mt-3 mb-1'
          : level === 2
          ? 'text-base font-bold text-zinc-100 mt-2.5 mb-1'
          : 'text-sm font-semibold text-zinc-100 mt-2 mb-0.5';
      elements.push(
        <div key={`${keyPrefix}-h-${i}`} className={cls}>
          {renderInlineMarkdown(headingMatch[2])}
        </div>
      );
      continue;
    }
    if (/^[-*•]\s+/.test(trimmed)) {
      elements.push(
        <div key={`${keyPrefix}-li-${i}`} className="flex gap-2 pl-2">
          <span className="text-zinc-500">•</span>
          <span>{renderInlineMarkdown(trimmed.replace(/^[-*•]\s+/, ''))}</span>
        </div>
      );
      continue;
    }

    // If a single line contains inline HTML tags like <font>, <span>, <b>, <i>, <br>
    if (/<(font|span|b|i|u|strong|em|small|mark|del|sub|sup|br)\b/i.test(line)) {
      const safeLine = convertInlineMarkdownToHtml(sanitizeHtml(line));
      elements.push(
        <p key={`${keyPrefix}-p-${i}`} className="leading-7" dangerouslySetInnerHTML={{ __html: safeLine }} />
      );
      continue;
    }

    elements.push(
      <p key={`${keyPrefix}-p-${i}`} className="leading-7">
        {renderInlineMarkdown(line)}
      </p>
    );
  }

  if (inCode && codeBuf.length > 0) {
    elements.push(
      <pre
        key={`${keyPrefix}-code-tail`}
        className="my-2 p-3 rounded-xl bg-zinc-950 border border-zinc-800 overflow-x-auto text-xs font-mono text-zinc-300"
      >
        {codeBuf.join('\n')}
      </pre>
    );
  }

  return elements;
}

/**
 * Hybrid renderer: splits structural HTML blocks (<details>, <table>, <div>, <style>)
 * from regular Markdown story prose so prose keeps crisp paragraph typography while HTML cards render natively!
 */
function renderHybridTextBlock(content: string): React.ReactNode {
  const cleaned = stripHarmlessRpTags(content).trim();
  if (!cleaned) return null;

  const htmlBlockRe = /(<details\b[\s\S]*?<\/details>|<table\b[\s\S]*?<\/table>|<style\b[\s\S]*?<\/style>[\s\S]*?<div\b[\s\S]*?<\/div>|<div\b[\s\S]*?<\/div>)/gi;
  const parts: Array<{ kind: 'html' | 'md'; value: string }> = [];
  let last = 0;
  let m: RegExpExecArray | null;

  while ((m = htmlBlockRe.exec(cleaned)) !== null) {
    if (m.index > last) {
      const mdPart = cleaned.slice(last, m.index).trim();
      if (mdPart) parts.push({ kind: 'md', value: mdPart });
    }
    parts.push({ kind: 'html', value: m[0] });
    last = htmlBlockRe.lastIndex;
  }
  if (last < cleaned.length) {
    const tail = cleaned.slice(last).trim();
    if (tail) parts.push({ kind: 'md', value: tail });
  }

  return (
    <div className="space-y-2">
      {parts.map((part, idx) => {
        if (part.kind === 'md') {
          return <div key={`md-${idx}`}>{renderPureMarkdown(part.value, `p${idx}`)}</div>;
        }
        const safe = sanitizeHtml(part.value);
        const withMd = convertInlineMarkdownToHtml(safe)
          .replace(/\r?\n/g, '<br />')
          .replace(/(<\/?(?:details|summary|div|table|thead|tbody|tr|td|th|ul|ol|li|hr|blockquote|style)[^>]*>)\s*<br \/>/gi, '$1')
          .replace(/<br \/>\s*(<\/?(?:details|summary|div|table|thead|tbody|tr|td|th|ul|ol|li|hr|blockquote|style)[^>]*>)/gi, '$1');
        return (
          <div
            key={`html-${idx}`}
            className="text-sm leading-7 [&_details]:my-2 [&_details]:rounded-xl [&_details]:border [&_details]:border-zinc-800 [&_details]:bg-zinc-950/60 [&_details]:px-3.5 [&_details]:py-2.5 [&_summary]:cursor-pointer [&_summary]:font-medium [&_summary]:select-none [&_table]:w-full [&_table]:border-collapse [&_th]:border [&_th]:border-zinc-700 [&_th]:px-2 [&_th]:py-1 [&_td]:border [&_td]:border-zinc-800 [&_td]:px-2 [&_td]:py-1 [&_hr]:my-3 [&_hr]:border-zinc-800"
            dangerouslySetInnerHTML={{ __html: withMd }}
          />
        );
      })}
    </div>
  );
}

const ThinkBlock: React.FC<{ content: string; tagName?: string; closed?: boolean }> = ({
  content,
  tagName,
  closed,
}) => {
  const [open, setOpen] = useState(false);

  return (
    <div className="my-2 rounded-xl border border-zinc-800 bg-zinc-950/70 overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center gap-2 px-3 py-2 text-xs text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900/60 transition-colors"
      >
        {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
        <Brain className="w-3.5 h-3.5 text-indigo-400" />
        <span>
          {closed
            ? `思维链 ${tagName && tagName !== 'think' ? `(${tagName})` : ''}（点击展开/收起）`
            : '正在思考...'}
        </span>
        <span className="ml-auto text-[10px] text-zinc-500">{content.length} 字</span>
      </button>
      {open && (
        <div className="px-3.5 pb-3 pt-1 border-t border-zinc-800/70 text-xs text-zinc-400 whitespace-pre-wrap leading-6 max-h-72 overflow-y-auto">
          {content}
        </div>
      )}
    </div>
  );
};

function splitIframeBlocks(segments: Segment[]): Segment[] {
  const out: Segment[] = [];
  // Match both explicit regex-replaced AETHER_IFRAME blocks AND fenced HTML/text code blocks containing full interactive HTML (e.g. 破产大小姐 ```text <body>...```)
  const combinedRe =
    /<!--AETHER_IFRAME_START-->([\s\S]*?)<!--AETHER_IFRAME_END-->|```(?:html|text|xml)?\s*\r?\n([\s\S]*?)```/gi;
  for (const seg of segments) {
    if (seg.type !== 'text') {
      out.push(seg);
      continue;
    }
    let last = 0;
    let m: RegExpExecArray | null;
    combinedRe.lastIndex = 0;
    while ((m = combinedRe.exec(seg.content)) !== null) {
      const explicitHtml = m[1];
      const fencedBody = m[2];
      const isInteractiveHtmlFence =
        fencedBody !== undefined &&
        (/<!doctype\b|<html\b|<body\b|<script\b/i.test(fencedBody) ||
          (/<style\b/i.test(fencedBody) && /<div\b/i.test(fencedBody)));

      if (explicitHtml === undefined && !isInteractiveHtmlFence) {
        // Leave normal non-HTML code blocks untouched for Markdown renderer
        continue;
      }

      if (m.index > last) {
        const before = seg.content.slice(last, m.index);
        if (before.trim()) out.push({ type: 'text', content: before });
      }
      const html = (explicitHtml ?? fencedBody ?? '').trim();
      if (html) out.push({ type: 'iframe', content: html });
      last = combinedRe.lastIndex;
    }
    if (last < seg.content.length) {
      const rest = seg.content.slice(last);
      if (rest.trim() || out.length === 0) out.push({ type: 'text', content: rest });
    }
  }
  return out;
}

export const MessageContent: React.FC<Props> = ({ text, bridgeContext }) => {
  const segments = splitIframeBlocks(splitThinkSegments(text));
  return (
    <div className="text-[15px] text-zinc-200 break-words space-y-1.5">
      {segments.map((seg, idx) =>
        seg.type === 'think' ? (
          <ThinkBlock key={idx} content={seg.content} tagName={seg.tagName} closed={seg.closed} />
        ) : seg.type === 'iframe' ? (
          <div key={idx} className="my-2">
            <SandboxedHtmlFrame
              html={seg.content}
              chatId={bridgeContext?.chatId}
              characterName={bridgeContext?.characterName}
              userName={bridgeContext?.userName}
              messages={bridgeContext?.messages}
              currentMessageIndex={bridgeContext?.currentMessageIndex}
              statData={bridgeContext?.statData}
              worldbookMeta={bridgeContext?.worldbookMeta}
              presetMeta={bridgeContext?.presetMeta}
              defaultHeight={460}
              title="角色卡交互界面"
            />
          </div>
        ) : (
          <div key={idx}>{renderHybridTextBlock(seg.content)}</div>
        )
      )}
    </div>
  );
};
