export type LogCategory = 'llm' | 'mvu' | 'status' | 'memory' | 'director' | 'lorebook' | 'system';
export type LogLevel = 'info' | 'warn' | 'error';

export interface RuntimeLogEntry {
  id: string;
  timestamp: string;
  level: LogLevel;
  category: LogCategory;
  title: string;
  summary: string;
  meta?: Record<string, any>;
  inputPreview?: string;
  outputPreview?: string;
  errorDetail?: string;
}

const MAX_LOGS = 300;
const buffer: RuntimeLogEntry[] = [];
let seq = 0;

export function redactSecrets(text: string): string {
  if (!text) return '';
  return String(text)
    .replace(/(Bearer\s+)[A-Za-z0-9._\-]{8,}/gi, '$1***REDACTED***')
    .replace(/\b(sk-[A-Za-z0-9_\-]{10,})\b/g, 'sk-***REDACTED***')
    .replace(/\b(AIza[0-9A-Za-z_\-]{16,})\b/g, 'AIza***REDACTED***')
    .replace(/([?&]key=)[^&\s]+/gi, '$1***REDACTED***');
}

function truncatePreview(text: string | undefined, maxLen = 4000): string | undefined {
  if (!text) return undefined;
  const clean = redactSecrets(text);
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen)}\n... (已截断，共 ${clean.length} 字符)`;
}

function formatTimeShort(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function logRuntime(entry: {
  level?: LogLevel;
  category: LogCategory;
  title: string;
  summary: string;
  meta?: Record<string, any>;
  inputPreview?: string;
  outputPreview?: string;
  errorDetail?: string;
}): RuntimeLogEntry {
  const level: LogLevel = entry.level || 'info';
  const timestamp = new Date().toISOString();
  const item: RuntimeLogEntry = {
    id: `log_${Date.now()}_${++seq}`,
    timestamp,
    level,
    category: entry.category,
    title: redactSecrets(entry.title),
    summary: redactSecrets(entry.summary),
    meta: entry.meta,
    inputPreview: truncatePreview(entry.inputPreview, 4000),
    outputPreview: truncatePreview(entry.outputPreview, 4000),
    errorDetail: truncatePreview(entry.errorDetail, 2000),
  };

  buffer.push(item);
  if (buffer.length > MAX_LOGS) {
    buffer.splice(0, buffer.length - MAX_LOGS);
  }

  // Concise single-line colored console output for PowerShell / terminal visibility
  const t = formatTimeShort(timestamp);
  const catTag = item.category.toUpperCase();
  const color =
    level === 'error' ? '\x1b[31m' : level === 'warn' ? '\x1b[33m' : '\x1b[36m';
  const reset = '\x1b[0m';
  const line = `${color}[${t}] [${catTag}]${reset} ${item.title} — ${item.summary}`;
  if (level === 'error') {
    console.error(line);
  } else if (level === 'warn') {
    console.warn(line);
  } else {
    console.log(line);
  }

  return item;
}

export function getRuntimeLogs(opts?: {
  category?: string;
  level?: string;
  limit?: number;
}): RuntimeLogEntry[] {
  let list = buffer;
  if (opts?.category && opts.category !== 'all') {
    list = list.filter((l) => l.category === opts.category);
  }
  if (opts?.level && opts.level !== 'all') {
    list = list.filter((l) => l.level === opts.level);
  }
  const limit = Math.max(1, Math.min(MAX_LOGS, opts?.limit || 150));
  return list.slice(-limit).reverse();
}

export function clearRuntimeLogs(): void {
  buffer.length = 0;
}
