import type { CharacterCard } from '../types';

export const FAVORITE_TAG = '收藏';

export function isFavoriteCard(card: Pick<CharacterCard, 'tags'>): boolean {
  return (card.tags || []).includes(FAVORITE_TAG);
}

/** Ensure `收藏` always appears first in any card's tag list */
export function sortTagsWithFavoriteFirst(tags: string[]): string[] {
  const unique = Array.from(new Set((tags || []).map((t) => t.trim()).filter(Boolean)));
  if (!unique.includes(FAVORITE_TAG)) return unique;
  return [FAVORITE_TAG, ...unique.filter((t) => t !== FAVORITE_TAG)];
}

/** Ensure `收藏` always appears first in tag filter / picker lists */
export function sortTagCountsWithFavoriteFirst(
  entries: Array<[string, number]>,
  sortBy: 'count' | 'name' = 'count'
): Array<[string, number]> {
  const favEntry = entries.find(([t]) => t === FAVORITE_TAG);
  const rest = entries.filter(([t]) => t !== FAVORITE_TAG);
  rest.sort((a, b) => (sortBy === 'name' ? a[0].localeCompare(b[0], 'zh-CN') : b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN')));
  return [favEntry || [FAVORITE_TAG, 0], ...rest];
}

export function normalizeTagKey(tag: string): string {
  return tag
    .toLowerCase()
    .trim()
    .replace(/^#/, '')
    .replace(/[\s_\-·.]+/g, '')
    .replace(/(?:es|s)$/i, (m, _off, str) => (str.length > 4 && /^[a-z]+$/i.test(str) ? '' : m));
}

/**
 * Curated bilingual (EN <-> ZH) RP tag synonym clusters.
 * Used for both real-time "similar tag" hints when adding tags and zero-LLM cross-language merge suggestions.
 */
const SYNONYM_GROUPS: string[][] = [
  ['收藏', 'favorite', 'favorites', 'fav', 'star', 'starred', '置顶', '常用'],
  ['奇幻', '西幻', '魔幻', 'fantasy', 'highfantasy', 'darkfantasy', 'magic', '魔法'],
  ['科幻', '未来', 'scifi', 'sci-fi', 'sciencefiction', 'futuristic', '星际', '太空'],
  ['赛博朋克', '赛博', 'cyberpunk', 'cyber'],
  ['现代', '都市', '日常', 'modern', 'contemporary', 'sliceoflife', 'sol', 'urban'],
  ['古风', '历史', '古代', 'historical', 'ancient', 'wuxia', 'xianxia', '武侠', '仙侠', '修仙'],
  ['异世界', '穿越', '转生', 'isekai', 'otherworld', 'reincarnation'],
  ['校园', '学园', '学院', 'school', 'campus', 'academy', 'college', 'university', 'highschool'],
  ['恋爱', '纯爱', '甜宠', '言情', 'romance', 'romantic', 'love', 'wholesome', 'fluff'],
  ['病娇', '黑化', 'yandere', 'obsessive', 'possessive'],
  ['傲娇', 'tsundere'],
  ['三无', '冷娇', '冰山', 'kuudere', 'cold', 'aloof'],
  ['天然呆', '呆萌', 'deredere', 'airhead', 'cute', '可爱'],
  ['腹黑', '黑心', 'scheming', 'manipulative', 'cunning'],
  ['御姐', '大姐姐', '姐姐', 'oneesan', 'olderwoman', 'mature', 'milf'],
  ['萝莉', '少女', 'loli', 'petite'],
  ['青梅竹马', '幼驯染', 'childhoodfriend', 'childhood'],
  ['女仆', '侍女', 'maid'],
  ['吸血鬼', '血族', 'vampire'],
  ['恶魔', '魅魔', '魔族', 'demon', 'succubus', 'devil'],
  ['天使', '圣女', 'angel', 'saint'],
  ['精灵', 'elf', 'elven'],
  ['兽耳', '兽娘', '猫娘', '狐娘', 'kemonomimi', 'neko', 'catgirl', 'foxgirl', 'kitsune', 'furry', '兽人'],
  ['人外', '非人', '怪物', 'monster', 'monstergirl', 'nonhuman', 'demihuman'],
  ['恐怖', '惊悚', '克苏鲁', '诡异', 'horror', 'thriller', 'lovecraft', 'cthulhu', 'creepy'],
  ['悬疑', '推理', '侦探', 'mystery', 'detective', 'crime'],
  ['末日', '废土', '丧尸', 'apocalypse', 'postapocalyptic', 'zombie', 'wasteland'],
  ['跑团', '文字冒险', 'RPG', 'rpg', 'textadventure', 'adventure', '冒险', '模拟器', 'simulator', 'sim', '游戏'],
  ['系统', '面板', '数值', 'system', 'mvu', 'status', '状态栏', 'game'],
  ['多角色', '群像', '后宫', 'multiple', 'multichar', 'group', 'harem', 'world', '世界卡'],
  ['剧情', '长篇', '慢热', 'story', 'plot', 'slowburn', 'narrative', 'lore', 'deep'],
  ['搞笑', '喜剧', '沙雕', 'comedy', 'funny', 'humor', 'parody'],
  ['虐心', '悲剧', '刀子', 'angst', 'tragedy', 'drama', 'dark', '暗黑'],
  ['治愈', '温馨', 'healing', 'comfort', 'cozy'],
  ['机甲', '机器人', '人工智能', 'mecha', 'robot', 'android', 'ai', 'cyborg'],
  ['同人', '二创', 'fanfic', 'fandom', 'anime', '二次元', '动漫', '原神', 'genshin', '崩铁', 'hsr'],
  ['R18', '成人', '色情', 'nsfw', 'smut', 'erotica', 'lewd', '18+'],
  ['全年龄', '清水', 'sfw'],
  ['女性', '女主', 'female', 'woman', 'girl', 'waifu'],
  ['男性', '男主', 'male', 'man', 'boy', 'husbando'],
  ['反派', '恶役', 'villain', 'villainess', 'enemy', '敌对'],
  ['师徒', '老师', '教师', 'teacher', 'sensei', 'mentor', 'master'],
  ['职场', '上司', '霸总', 'office', 'boss', 'ceo', 'coworker', 'workplace'],
  ['皇室', '公主', '女王', '骑士', 'royalty', 'princess', 'queen', 'knight', 'noble', '贵族'],
];

const SYNONYM_INDEX = new Map<string, number>();
SYNONYM_GROUPS.forEach((group, idx) => {
  for (const term of group) {
    SYNONYM_INDEX.set(normalizeTagKey(term), idx);
  }
});

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp: number[] = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[n];
}

export interface SimilarTagMatch {
  existingTag: string;
  reason: 'exact_norm' | 'synonym' | 'fuzzy';
  label: string;
}

/**
 * Find existing tags in the user's library that are identical (modulo case/punctuation),
 * bilingual/RP synonyms, or very close spellings to `inputTag`.
 */
export function findSimilarExistingTags(inputTag: string, existingTags: string[]): SimilarTagMatch[] {
  const clean = inputTag.replace(/^#/, '').trim();
  if (!clean) return [];
  const normIn = normalizeTagKey(clean);
  const inGroup = SYNONYM_INDEX.get(normIn);

  const matches: SimilarTagMatch[] = [];
  for (const existing of existingTags) {
    if (existing === clean) continue; // Exact same string: no conflict, just reuse silently
    const normEx = normalizeTagKey(existing);
    if (!normEx) continue;

    if (normEx === normIn) {
      matches.push({ existingTag: existing, reason: 'exact_norm', label: '写法相近（大小写/符号差异）' });
      continue;
    }

    const exGroup = SYNONYM_INDEX.get(normEx);
    if (inGroup !== undefined && exGroup !== undefined && inGroup === exGroup) {
      matches.push({ existingTag: existing, reason: 'synonym', label: '同义/跨语言重复' });
      continue;
    }

    // Containment for CJK or >=3-char Latin words
    if (normIn.length >= 2 && normEx.length >= 2 && (normIn.includes(normEx) || normEx.includes(normIn))) {
      const ratio = Math.min(normIn.length, normEx.length) / Math.max(normIn.length, normEx.length);
      if (ratio >= 0.5) {
        matches.push({ existingTag: existing, reason: 'fuzzy', label: '包含相似词根' });
        continue;
      }
    }

    // Short edit distance for typos / near spellings
    const maxLen = Math.max(normIn.length, normEx.length);
    if (maxLen >= 3) {
      const dist = levenshtein(normIn, normEx);
      if ((maxLen <= 5 && dist === 1) || (maxLen > 5 && dist <= 2)) {
        matches.push({ existingTag: existing, reason: 'fuzzy', label: '拼写近似' });
      }
    }
  }

  // Prioritize exact_norm > synonym > fuzzy
  const order = { exact_norm: 0, synonym: 1, fuzzy: 2 };
  return matches.sort((a, b) => order[a.reason] - order[b.reason]).slice(0, 4);
}

/**
 * Common Chub.ai / JanitorAI / community platform filler & overly generic tags
 * that add clutter without helping categorize a personal RP library.
 */
const PLATFORM_NOISE_TAGS = new Set(
  [
    'oc',
    'original',
    'originalcharacter',
    'character',
    'char',
    'bot',
    'chatbot',
    'ai',
    'rp',
    'roleplay',
    'roleplaying',
    'chub',
    'chubai',
    'janitor',
    'janitorai',
    'sillytavern',
    'tavern',
    'st',
    'v2',
    'v3',
    'card',
    'english',
    'en',
    'eng',
    'chinese',
    'cn',
    'zh',
    'zhcn',
    'anypov',
    'malepov',
    'fempov',
    'userpov',
    'pov',
    'fictional',
    'human',
    'person',
    'solo',
    'single',
    'female',
    'male',
    'woman',
    'man',
    'girl',
    'boy',
    'tall',
    'short',
    'slim',
    'curvy',
    'longhair',
    'shorthair',
    'blackhair',
    'whitehair',
    'silverhair',
    'blonde',
    'redhair',
    'blueeyes',
    'redeyes',
    'greeneyes',
    'browneyes',
    '2d',
    '3d',
    'realistic',
    'illustrated',
    'sfw',
    'nsfw',
    'explicit',
    'mature',
    'test',
    'imported',
    'root',
    'taverncard',
  ].map(normalizeTagKey)
);

export type RedundantReason = 'platform_noise' | 'synonym_merge' | 'excess_singleton' | 'malformed';

export interface RedundantTagItem {
  id: string; // `${characterId}::${tag}`
  characterId: string;
  characterName: string;
  tag: string;
  reason: RedundantReason;
  reasonLabel: string;
  action: 'remove' | 'merge';
  mergeTarget?: string;
}

/**
 * Zero-LLM heuristic analyzer for cleaning up bloated tags (e.g. Chub.ai imports with 10-20+ tags).
 * Never mutates data directly — returns structured suggestions for user review.
 */
export function analyzeRedundantTags(
  allCharacters: CharacterCard[],
  scopeCharacterId?: string | null
): RedundantTagItem[] {
  const globalCounts = new Map<string, number>();
  const allUniqueTags: string[] = [];
  for (const c of allCharacters) {
    for (const raw of c.tags || []) {
      const t = raw.trim();
      if (!t || t === FAVORITE_TAG) continue;
      globalCounts.set(t, (globalCounts.get(t) || 0) + 1);
    }
  }
  for (const t of globalCounts.keys()) allUniqueTags.push(t);

  // Determine preferred canonical tag per synonym group (prefer Chinese tag, then highest global count)
  const groupCanonical = new Map<number, string>();
  const hasCjk = (s: string) => /[\u4e00-\u9fff]/.test(s);
  for (const t of allUniqueTags) {
    const g = SYNONYM_INDEX.get(normalizeTagKey(t));
    if (g === undefined) continue;
    const cur = groupCanonical.get(g);
    if (!cur) {
      groupCanonical.set(g, t);
    } else {
      const tCjk = hasCjk(t);
      const curCjk = hasCjk(cur);
      const tCnt = globalCounts.get(t) || 0;
      const curCnt = globalCounts.get(cur) || 0;
      if ((tCjk && !curCjk) || (tCjk === curCjk && tCnt > curCnt)) {
        groupCanonical.set(g, t);
      }
    }
  }

  const targets = scopeCharacterId
    ? allCharacters.filter((c) => c.id === scopeCharacterId)
    : allCharacters;

  const items: RedundantTagItem[] = [];
  const seen = new Set<string>();

  for (const card of targets) {
    const cardTags = (card.tags || []).map((t) => t.trim()).filter((t) => t && t !== FAVORITE_TAG);
    const cardTagSet = new Set(cardTags);

    for (const tag of cardTags) {
      const key = `${card.id}::${tag}`;
      if (seen.has(key)) continue;
      const norm = normalizeTagKey(tag);

      // 1. Malformed / overly long / pure symbol-number tags
      if (tag.length > 18 || /^[\d\s\-_./#]+$/.test(tag)) {
        seen.add(key);
        items.push({
          id: key,
          characterId: card.id,
          characterName: card.name,
          tag,
          reason: 'malformed',
          reasonLabel: tag.length > 18 ? '过长句子型标签' : '纯数字/符号无效标签',
          action: 'remove',
        });
        continue;
      }

      // 2. Synonym / cross-language merge candidate
      const g = SYNONYM_INDEX.get(norm);
      if (g !== undefined) {
        const canonical = groupCanonical.get(g);
        if (canonical && canonical !== tag) {
          seen.add(key);
          const alreadyHasCanonical = cardTagSet.has(canonical);
          items.push({
            id: key,
            characterId: card.id,
            characterName: card.name,
            tag,
            reason: 'synonym_merge',
            reasonLabel: alreadyHasCanonical
              ? `与本卡已有「#${canonical}」重复`
              : `可统一合并为库内「#${canonical}」`,
            action: alreadyHasCanonical ? 'remove' : 'merge',
            mergeTarget: canonical,
          });
          continue;
        }
      }

      // 3. Platform filler / overly generic noise words (e.g. Chub.ai imports)
      if (PLATFORM_NOISE_TAGS.has(norm)) {
        seen.add(key);
        items.push({
          id: key,
          characterId: card.id,
          characterName: card.name,
          tag,
          reason: 'platform_noise',
          reasonLabel: '平台水词 / 过宽泛通用标签',
          action: 'remove',
        });
        continue;
      }

      // 4. Excess singleton tags on bloated cards (> 6 tags on this card and only appears once in library)
      if (cardTags.length > 6 && (globalCounts.get(tag) || 0) <= 1) {
        seen.add(key);
        items.push({
          id: key,
          characterId: card.id,
          characterName: card.name,
          tag,
          reason: 'excess_singleton',
          reasonLabel: `本卡标签过多（${cardTags.length} 个）且全库仅此卡独有`,
          action: 'remove',
        });
      }
    }
  }

  return items;
}
