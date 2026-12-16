import type { CharacterCard, ChatSession, Lorebook, Persona } from '../types';

export type LorebookCategory = 'general' | 'character' | 'chat_crystallized';

export interface LorebookBindingMeta {
  category: LorebookCategory;
  boundCharacters: Array<{ id: string; name: string }>;
  boundPersonas: Array<{ id: string; name: string }>;
  boundChats: Array<{ id: string; title: string; characterName: string }>;
  isUnmounted: boolean;
}

function looksLikeCrystallizedBook(lb: Lorebook): boolean {
  const name = (lb.name || '').toLowerCase();
  const tags = (lb.tags || []).map((t) => t.toLowerCase());
  if (tags.some((t) => t.includes('沉淀') || t === 'chatbook' || t === '对话专属')) return true;
  if (name.includes('沉淀') || name.includes('chatbook') || name.includes('对话世界书') || name.includes('专属世界书')) {
    return true;
  }
  return false;
}

/**
 * Dynamically resolves live bindings (character names, persona names, chat titles) by ID.
 * Whenever a character card or chat is renamed/updated, the computed labels update immediately.
 */
export function buildLorebookBindingMap(
  lorebooks: Lorebook[],
  characters: CharacterCard[],
  personas: Persona[],
  chats: ChatSession[]
): Map<string, LorebookBindingMeta> {
  const charById = new Map(characters.map((c) => [c.id, c]));
  const charBindings = new Map<string, Array<{ id: string; name: string }>>();
  const personaBindings = new Map<string, Array<{ id: string; name: string }>>();
  const chatBindings = new Map<string, Array<{ id: string; title: string; characterName: string }>>();

  for (const c of characters) {
    const ids = new Set<string>([...(c.linkedLorebookIds || []), ...(c.linkedLorebookId ? [c.linkedLorebookId] : [])]);
    for (const lbId of ids) {
      const list = charBindings.get(lbId) || [];
      list.push({ id: c.id, name: c.name });
      charBindings.set(lbId, list);
    }
  }

  for (const p of personas) {
    for (const lbId of p.linkedLorebookIds || []) {
      const list = personaBindings.get(lbId) || [];
      list.push({ id: p.id, name: p.name });
      personaBindings.set(lbId, list);
    }
  }

  for (const ch of chats) {
    const charName = charById.get(ch.characterId)?.name || '未知角色';
    for (const lbId of ch.activeLorebookIds || []) {
      const list = chatBindings.get(lbId) || [];
      list.push({ id: ch.id, title: ch.title, characterName: charName });
      chatBindings.set(lbId, list);
    }
  }

  const map = new Map<string, LorebookBindingMeta>();
  for (const lb of lorebooks) {
    const boundCharacters = charBindings.get(lb.id) || [];
    const boundPersonas = personaBindings.get(lb.id) || [];
    const boundChats = chatBindings.get(lb.id) || [];

    let category: LorebookCategory;
    if (
      looksLikeCrystallizedBook(lb) ||
      (!lb.enabledGlobal && boundCharacters.length === 0 && boundPersonas.length === 0 && boundChats.length > 0)
    ) {
      category = 'chat_crystallized';
    } else if (boundCharacters.length > 0) {
      category = 'character';
    } else {
      category = 'general';
    }

    const isUnmounted =
      !lb.enabledGlobal &&
      boundCharacters.length === 0 &&
      boundPersonas.length === 0 &&
      boundChats.length === 0;

    map.set(lb.id, {
      category,
      boundCharacters,
      boundPersonas,
      boundChats,
      isUnmounted,
    });
  }

  return map;
}
