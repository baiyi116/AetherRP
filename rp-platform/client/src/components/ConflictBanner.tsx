import React, { useEffect, useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronRight, EyeOff, PowerOff } from 'lucide-react';
import type { ConflictWarning, Preset } from '../types';
import { api } from '../api';

interface Props {
  presetId?: string;
  characterId?: string;
  presets?: Preset[];
  refreshKey?: number;
  onActionApplied?: () => void;
}

const DISMISSED_KEY = 'aetherrp_dismissed_conflicts_v1';

function loadDismissed(): Set<string> {
  try {
    const raw = localStorage.getItem(DISMISSED_KEY);
    return new Set(raw ? JSON.parse(raw) : []);
  } catch {
    return new Set();
  }
}

function saveDismissed(set: Set<string>) {
  try {
    localStorage.setItem(DISMISSED_KEY, JSON.stringify(Array.from(set)));
  } catch {
    // ignore
  }
}

export const ConflictBanner: React.FC<Props> = ({
  presetId,
  characterId,
  presets,
  refreshKey = 0,
  onActionApplied,
}) => {
  const [warnings, setWarnings] = useState<ConflictWarning[]>([]);
  const [dismissed, setDismissed] = useState<Set<string>>(() => loadDismissed());
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    api
      .detectConflicts({ presetId, characterId })
      .then((res) => setWarnings(res.warnings || []))
      .catch(() => {});
  }, [presetId, characterId, refreshKey]);

  const visible = warnings.filter((w) => !dismissed.has(w.id));
  if (visible.length === 0) return null;

  const dismissOne = (id: string) => {
    const next = new Set(dismissed);
    next.add(id);
    setDismissed(next);
    saveDismissed(next);
  };

  const dismissAll = () => {
    const next = new Set(dismissed);
    for (const w of visible) next.add(w.id);
    setDismissed(next);
    saveDismissed(next);
  };

  const handleOptionalDisable = async (w: ConflictWarning) => {
    if (w.sourceType === 'regex_rule') {
      await api.updateRegex(w.sourceId, { enabled: false });
      onActionApplied?.();
    } else if (w.sourceType === 'script') {
      await api.updateScript(w.sourceId, { enabled: false });
      onActionApplied?.();
    } else if (w.sourceType === 'preset_block' && w.blockIdentifier && presets) {
      const targetPreset = presets.find((p) => p.id === w.sourceId);
      if (targetPreset) {
        const nextPrompts = targetPreset.prompts.map((b) =>
          b.identifier === w.blockIdentifier ? { ...b, enabled: false } : b
        );
        await api.updatePreset(targetPreset.id, { prompts: nextPrompts });
        onActionApplied?.();
      }
    }
    setWarnings((prev) => prev.filter((x) => x.id !== w.id));
  };

  return (
    <div className="bg-amber-950/35 border border-amber-500/30 rounded-xl overflow-hidden text-xs">
      <div className="flex items-center justify-between gap-2 px-3.5 py-2">
        <button
          onClick={() => setExpanded((v) => !v)}
          className="flex items-center gap-2 text-amber-200 hover:text-amber-100 text-left min-w-0 flex-1"
        >
          {expanded ? <ChevronDown className="w-3.5 h-3.5 shrink-0" /> : <ChevronRight className="w-3.5 h-3.5 shrink-0" />}
          <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <span className="truncate font-medium">
            重复功能雷达：检测到 {visible.length} 项预设/正则/脚本与平台原生功能重叠（仅供参考，不强制关闭）
          </span>
        </button>
        <button
          onClick={dismissAll}
          className="text-[11px] text-amber-300/70 hover:text-amber-100 shrink-0 px-2 py-0.5 rounded hover:bg-amber-500/10"
        >
          全部忽略
        </button>
      </div>

      {expanded && (
        <div className="px-3.5 pb-3 pt-1 border-t border-amber-500/20 space-y-2">
          {visible.map((w) => (
            <div key={w.id} className="bg-zinc-950/70 border border-amber-500/20 rounded-lg p-2.5 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-amber-200">{w.title}</span>
                <div className="flex items-center gap-1.5">
                  {w.category !== 'cache' && (
                    <button
                      onClick={() => handleOptionalDisable(w)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 text-[11px]"
                    >
                      <PowerOff className="w-3 h-3" /> 关闭此项
                    </button>
                  )}
                  <button
                    onClick={() => dismissOne(w.id)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-[11px]"
                  >
                    <EyeOff className="w-3 h-3" /> 忽略
                  </button>
                </div>
              </div>
              <p className="text-[11px] text-zinc-400 leading-relaxed">{w.detail}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
