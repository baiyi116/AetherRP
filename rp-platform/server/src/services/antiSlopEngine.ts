import type { ChatMessage, Phase2Config } from '../types/models.js';

export interface AntiSlopAnalysis {
  overusedWords: Array<{ word: string; count: number }>;
  promptText: string;
}

/**
 * Hybrid Static + Dynamic Anti-Slop ("杀八股") Guard:
 * 1) Static layer: concise user-editable prompt (can be cleared to disable)
 * 2) Dynamic layer: scans the latest N assistant messages in the current chat for overused
 *    cliché words, excluding any character-specific signature words in `whitelist`.
 */
export function buildAntiSlopBlock(params: {
  messages: ChatMessage[];
  config: Phase2Config['antiSlop'];
  characterWhitelist?: string[];
}): AntiSlopAnalysis {
  const { messages, config, characterWhitelist = [] } = params;
  if (!config?.enabled) return { overusedWords: [], promptText: '' };

  const parts: string[] = [];
  if (config.staticPrompt?.trim()) {
    parts.push(config.staticPrompt.trim());
  }

  const overusedWords: Array<{ word: string; count: number }> = [];
  if (config.enableDynamicMonitor && config.watchWords?.length > 0) {
    const whitelistSet = new Set(characterWhitelist.map((w) => w.trim().toLowerCase()).filter(Boolean));
    const assistantMsgs = messages
      .filter((m) => m.role === 'assistant')
      .slice(-(config.dynamicWindowMessages || 5));

    const combinedText = assistantMsgs
      .map((m) =>
        (m.swipes[m.activeSwipe] ?? '')
          .replace(/<(think(?:ing|_[^>\s]*)?|thought|draft)>[\s\S]*?<\/\1>/gi, '')
      )
      .join('\n');

    const threshold = Math.max(2, config.repeatThreshold || 3);
    for (const rawWord of config.watchWords) {
      const word = rawWord.trim();
      if (!word || whitelistSet.has(word.toLowerCase())) continue;
      const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const matches = combinedText.match(new RegExp(escaped, 'gi'));
      const count = matches ? matches.length : 0;
      if (count >= threshold) {
        overusedWords.push({ word, count });
      }
    }

    overusedWords.sort((a, b) => b.count - a.count);
    if (overusedWords.length > 0) {
      const summary = overusedWords
        .slice(0, 8)
        .map((x) => `「${x.word}」(${x.count}次)`)
        .join('、');
      parts.push(
        `【本轮动态反复读提醒】近期回复中已高频出现：${summary}。本轮请刻意避开这些重复词汇，改用更自然具体的动词与日常口语表达。`
      );
    }
  }

  return {
    overusedWords,
    promptText: parts.join('\n\n'),
  };
}
