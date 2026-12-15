export type BgTaskKey = 'memory' | 'clock' | 'outline' | 'status';

export interface BgTaskStatusItem {
  state: 'idle' | 'running' | 'ok' | 'error';
  error?: string;
  updatedAt: string;
}

export type ChatBgTaskStatus = Record<BgTaskKey, BgTaskStatusItem>;

const store = new Map<string, ChatBgTaskStatus>();

function defaultStatus(): ChatBgTaskStatus {
  const now = new Date().toISOString();
  return {
    memory: { state: 'idle', updatedAt: now },
    clock: { state: 'idle', updatedAt: now },
    outline: { state: 'idle', updatedAt: now },
    status: { state: 'idle', updatedAt: now },
  };
}

export function getChatBgStatus(chatId: string): ChatBgTaskStatus {
  return store.get(chatId) || defaultStatus();
}

export function setChatBgTaskState(
  chatId: string,
  task: BgTaskKey,
  state: 'running' | 'ok' | 'error',
  error?: string
): void {
  const cur = store.get(chatId) || defaultStatus();
  cur[task] = {
    state,
    error: state === 'error' ? error : undefined,
    updatedAt: new Date().toISOString(),
  };
  store.set(chatId, cur);
}
