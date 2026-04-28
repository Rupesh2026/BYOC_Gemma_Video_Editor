import { NavLink } from 'react-router-dom';
import { Film, LayoutGrid, Cpu } from 'lucide-react';
import { cn } from '../lib/utils';

export function Sidebar({
  isCollapsed = false,
  onToggle = () => {}
}: {
  isCollapsed?: boolean;
  onToggle?: (collapsed: boolean) => void;
}) {
  return (
    <aside
      className={cn(
        "fixed left-0 top-0 h-screen flex flex-col bg-white border-r border-gray-200 z-20 transition-all duration-300",
        isCollapsed ? "w-[60px]" : "w-[220px]"
      )}
    >
      {/* Logo / Toggle */}
      <button
        onClick={() => onToggle(!isCollapsed)}
        title={isCollapsed ? "Open sidebar" : "Close sidebar"}
        className={cn(
          "w-full flex items-center py-5 border-b border-gray-200 hover:bg-gray-50 transition-colors cursor-pointer",
          isCollapsed ? "justify-center px-0" : "px-5 gap-2.5"
        )}
      >
        <div className="w-7 h-7 shrink-0 rounded-lg bg-gray-900 flex items-center justify-center">
          <Film size={14} className="text-white" />
        </div>
        {!isCollapsed && <span className="font-semibold text-sm tracking-tight text-gray-900 truncate">ClipForge</span>}
      </button>

      {/* Nav */}
      <nav className="flex-1 px-3 py-4 space-y-0.5 overflow-hidden">
        <NavLink
          to="/"
          title="Library"
          className={({ isActive }) =>
            cn('flex items-center gap-3 py-2 rounded-lg text-sm transition-colors',
              isCollapsed ? "justify-center px-0" : "px-3",
              isActive
                ? 'bg-gray-100 text-gray-900'
                : 'text-gray-500 hover:text-gray-800 hover:bg-gray-100',
            )
          }
        >
          <LayoutGrid size={16} className="shrink-0" />
          {!isCollapsed && <span className="truncate">Library</span>}
        </NavLink>
        <NavLink
          to="/vlogs"
          title="Vlogs"
          className={({ isActive }) =>
            cn('flex items-center gap-3 py-2 rounded-lg text-sm transition-colors',
              isCollapsed ? "justify-center px-0" : "px-3",
              isActive
                ? 'bg-gray-100 text-gray-900'
                : 'text-gray-500 hover:text-gray-800 hover:bg-gray-100',
            )
          }
        >
          <Film size={16} className="shrink-0" />
          {!isCollapsed && <span className="truncate">Vlogs</span>}
        </NavLink>
      </nav>

      {/* Footer */}
      <div className={cn("py-4 border-t border-gray-200 flex flex-col gap-4", isCollapsed ? "px-0 items-center" : "px-4")}>
        <div className={cn("flex items-center text-xs text-gray-400", isCollapsed ? "justify-center" : "gap-2")}>
          <Cpu size={13} className="shrink-0" />
          {!isCollapsed && <span className="truncate">Local · BYOC</span>}
        </div>
      </div>
    </aside>
  );
}
