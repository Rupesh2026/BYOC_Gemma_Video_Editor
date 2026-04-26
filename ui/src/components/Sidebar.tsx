import { NavLink } from 'react-router-dom';
import { Film, LayoutGrid, Settings, Cpu } from 'lucide-react';
import { cn } from '../lib/utils';

export function Sidebar() {
  return (
    <aside className="fixed left-0 top-0 h-screen w-[220px] flex flex-col bg-surface border-r border-white/[0.06] z-20">
      {/* Logo */}
      <div className="flex items-center gap-2.5 px-5 py-5 border-b border-white/[0.06]">
        <div className="w-7 h-7 rounded-lg bg-violet-600 flex items-center justify-center">
          <Film size={14} className="text-white" />
        </div>
        <span className="font-semibold text-sm tracking-tight text-white">ClipForge</span>
      </div>

      {/* Nav */}
      <nav className="flex-1 px-3 py-4 space-y-0.5">
        <NavLink
          to="/"
          className={({ isActive }) =>
            cn('flex items-center gap-3 px-3 py-2 rounded-lg text-sm transition-colors',
              isActive
                ? 'bg-violet-600/15 text-violet-300'
                : 'text-gray-400 hover:text-gray-200 hover:bg-white/[0.04]',
            )
          }
        >
          <LayoutGrid size={16} />
          Library
        </NavLink>
      </nav>

      {/* Footer */}
      <div className="px-4 py-4 border-t border-white/[0.06]">
        <div className="flex items-center gap-2 text-xs text-gray-500">
          <Cpu size={13} />
          <span>Local · BYOC</span>
        </div>
      </div>
    </aside>
  );
}
