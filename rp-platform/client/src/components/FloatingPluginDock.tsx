import React, { useState } from 'react';
import { X, GripHorizontal } from 'lucide-react';
import type { PluginItem } from '../types';
import { PluginFrame, type PluginRuntimeContext } from './PluginFrame';

interface FloatingPluginDockProps {
  plugins: PluginItem[];
  context: PluginRuntimeContext;
  onSetInput: (text: string) => void;
  onSendMessage: (text: string) => void;
  onToast: (msg: string) => void;
  onStorageSynced: (pluginId: string, storageData: Record<string, any>) => void;
}

export const FloatingPluginDock: React.FC<FloatingPluginDockProps> = ({
  plugins,
  context,
  onSetInput,
  onSendMessage,
  onToast,
  onStorageSynced,
}) => {
  const [openId, setOpenId] = useState<string | null>(null);
  const [pos, setPos] = useState<{ right: number; bottom: number }>(() => ({
    right: typeof window !== 'undefined' && window.innerWidth < 768 ? 12 : 20,
    bottom: typeof window !== 'undefined' && window.innerWidth < 768 ? 204 : 132,
  }));

  if (plugins.length === 0) return null;

  const activePlugin = plugins.find((p) => p.id === openId) || null;

  const startDrag = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const origRight = pos.right;
    const origBottom = pos.bottom;

    const onMove = (mv: MouseEvent) => {
      const dx = mv.clientX - startX;
      const dy = mv.clientY - startY;
      setPos({
        right: Math.max(12, Math.min(window.innerWidth - 120, origRight - dx)),
        bottom: Math.max(20, Math.min(window.innerHeight - 120, origBottom - dy)),
      });
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  return (
    <div
      style={{ right: `${pos.right}px`, bottom: `${pos.bottom}px` }}
      className="fixed z-30 flex flex-col items-end gap-2 pointer-events-none"
    >
      {activePlugin && (
        <div className="pointer-events-auto w-80 h-96 rounded-2xl border border-zinc-700/90 bg-zinc-950 shadow-2xl overflow-hidden flex flex-col resize">
          <div
            onMouseDown={startDrag}
            className="px-3 py-2 bg-zinc-900 border-b border-zinc-800 flex items-center justify-between cursor-move select-none"
          >
            <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-200 truncate">
              <GripHorizontal className="w-3.5 h-3.5 text-zinc-500" />
              <span>{activePlugin.icon}</span>
              <span className="truncate">{activePlugin.name}</span>
            </div>
            <button
              onClick={() => setOpenId(null)}
              className="p-0.5 rounded hover:bg-zinc-800 text-zinc-400 hover:text-zinc-100"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="flex-1 min-h-0">
            <PluginFrame
              plugin={activePlugin}
              context={context}
              onSetInput={onSetInput}
              onSendMessage={onSendMessage}
              onToast={onToast}
              onStorageSynced={onStorageSynced}
            />
          </div>
        </div>
      )}

      {/* Compact Desktop-Pet Style Floating Launcher Pills */}
      <div className="pointer-events-auto flex items-center gap-1.5 bg-zinc-900/90 backdrop-blur border border-zinc-700/80 rounded-full p-1 shadow-xl">
        <div
          onMouseDown={startDrag}
          title="拖动浮窗位置"
          className="px-1.5 py-1 text-zinc-500 hover:text-zinc-300 cursor-move"
        >
          <GripHorizontal className="w-3.5 h-3.5" />
        </div>
        {plugins.map((p) => {
          const isOpen = openId === p.id;
          return (
            <button
              key={p.id}
              onClick={() => setOpenId(isOpen ? null : p.id)}
              title={`${p.name} — ${p.description}`}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium transition ${
                isOpen
                  ? 'bg-indigo-600 text-white shadow'
                  : 'bg-zinc-800/90 hover:bg-zinc-700 text-zinc-200'
              }`}
            >
              <span>{p.icon}</span>
              <span className="max-w-[90px] truncate">{p.name}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
