import {useEffect, useRef, useState} from "react";
import {useLocation, useNavigate} from "react-router-dom";
import {Check, Layers3, LayoutGrid, PanelLeft, Search, Settings, UserRound} from "lucide-react";
import "./workspace-menu.css";

export type Appearance = "light" | "dark" | "system";
const themes=[
  ["light","Светлая тема"],
  ["dark","Тёмная тема"],
  ["system","Как в системе"],
] as const;

function ThemePreview(){
  return <span className="theme-preview" aria-hidden="true">
    <svg viewBox="0 0 84 54" fill="none">
      <path d="M21 0V54M5 18H16M5 25H13M5 32H16M5 39H12" stroke="currentColor" opacity=".45"/>
      <circle cx="9" cy="9" r="3" fill="var(--preview-accent)"/>
      <path d="M28 10H51" stroke="currentColor" strokeWidth="3"/>
      <rect x="28" y="18" width="22" height="28" rx="3" fill="var(--preview-accent)"/>
      <g className="theme-chart">
        <rect x="55" y="18" width="22" height="28" rx="3" stroke="currentColor" opacity=".35"/>
        <path d="M60 39V32M66 39V25M72 39V29" stroke="currentColor" strokeWidth="2"/>
      </g>
    </svg>
    <Check size={14}/>
  </span>;
}
type Props = {
  appearance: Appearance;
  theme: (value: Appearance) => void;
  expanded: boolean;
  toggleSidebar: () => void;
  search: () => void;
  pickSection: () => void;
};

export default function WorkspaceMenu({appearance, theme, expanded, toggleSidebar, search, pickSection}: Props) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const location = useLocation();

  function place() {
    const menu = panel.current;
    const rect = button.current?.getBoundingClientRect();
    if (!menu || !rect) return;
    menu.style.top = `${rect.bottom + 5}px`;
    const right = Math.min(Math.max(8, innerWidth - rect.right), Math.max(8, innerWidth - 368));
    menu.style.right = `${right}px`;
    menu.style.maxHeight = `${Math.max(0, innerHeight - rect.bottom - 15)}px`;
  }
  useEffect(() => {
    panel.current?.hidePopover();
  }, [location]);
  useEffect(() => {
    if (!open) return;
    const close = () => panel.current?.hidePopover();
    const shortcut = (e: KeyboardEvent) => {if ((e.metaKey || e.ctrlKey) && ["KeyK","KeyB"].includes(e.code)) close();};
    window.addEventListener("resize", place);
    window.addEventListener("scroll", close);
    window.addEventListener("keydown", shortcut);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", close);
      window.removeEventListener("keydown", shortcut);
    };
  }, [open]);
  function choose(action: () => void) {
    panel.current?.hidePopover();
    button.current?.focus({preventScroll:true});
    action();
  }
  return <>
    <button className="control-trigger" ref={button} type="button" aria-label="Быстрое меню"
      title="Быстрое меню" aria-haspopup="menu" aria-expanded={open} aria-controls="quick-menu"
      popoverTarget="quick-menu" onKeyDown={event => {
        if (["ArrowDown","ArrowUp","Enter"," "].includes(event.key)) {
          event.preventDefault();
          panel.current?.showPopover();
          panel.current?.querySelector<HTMLButtonElement>(event.key === "ArrowUp" ? ":scope > button:last-child" : "button")?.focus();
        }
      }}>
      <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.55" aria-hidden="true">
        <rect x="2" y="2.5" width="16" height="6" rx="3"/><circle cx="5.2" cy="5.5" r="1" fill="currentColor"/>
        <rect x="2" y="11.5" width="16" height="6" rx="3"/><circle cx="14.8" cy="14.5" r="1" fill="currentColor"/>
      </svg>
    </button>
    <div id="quick-menu" className="control-menu" ref={panel} popover="auto" role="menu" aria-label="Быстрые действия"
      onBeforeToggle={e => { if (e.newState === "open") place(); }}
      onToggle={e => setOpen(e.newState === "open")}
      onBlur={e => {if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget) && e.relatedTarget !== button.current) panel.current?.hidePopover();}}
      onKeyDown={e => {
        if (e.key === "Escape") {
          e.preventDefault();
          panel.current?.hidePopover();
          button.current?.focus();
          return;
        }
        const items = Array.from(e.currentTarget.querySelectorAll("button"));
        const index = items.indexOf(document.activeElement as HTMLButtonElement);
        if(index>=0&&index<themes.length&&(e.key==="ArrowLeft"||e.key==="ArrowRight")){
          e.preventDefault();
          items[(index+(e.key==="ArrowRight"?1:-1)+themes.length)%themes.length].focus();
          return;
        }
        const next = {ArrowDown:index + 1, ArrowUp:index - 1, Home:0, End:items.length-1}[e.key];
        if (next !== undefined) {
          e.preventDefault();
          items[(next + items.length) % items.length].focus();
        }
      }}>
      <div className="theme-options" role="group" aria-label="Оформление">
        {themes.map(([value,label])=>
          <button key={value} data-appearance={value} role="menuitemradio" aria-checked={appearance===value}
            onClick={()=>choose(()=>theme(value))}>
            <ThemePreview/>{label}
          </button>)}
      </div>
      <hr/>
      <button role="menuitem" onClick={() => choose(() => navigate("/projects"))}>
        <Layers3/>Все проекты
      </button>
      <button role="menuitem" aria-keyshortcuts="Meta+Shift+K Control+Shift+K" onClick={() => choose(pickSection)}>
        <LayoutGrid/>Перейти к разделу <kbd aria-hidden="true">{navigator.platform.startsWith("Mac")?"⇧⌘K":"Ctrl ⇧ K"}</kbd>
      </button>
      <button role="menuitem" aria-keyshortcuts="Meta+K Control+K" onClick={() => choose(search)}>
        <Search/>Поиск по упоминаниям <kbd aria-hidden="true">{navigator.platform.startsWith("Mac")?"⌘K":"Ctrl K"}</kbd>
      </button>
      <button role="menuitem" aria-keyshortcuts="Meta+B Control+B" onClick={() => choose(toggleSidebar)}>
        <PanelLeft/>{expanded?"Свернуть":"Развернуть"} боковое меню
        <kbd aria-hidden="true">{navigator.platform.startsWith("Mac")?"⌘B":"Ctrl B"}</kbd>
      </button>
      <hr/>
      <button role="menuitem" onClick={() => choose(() => navigate("/profile"))}>
        <UserRound/>Мой профиль
      </button>
      <button role="menuitem" onClick={() => choose(() => navigate("/settings"))}>
        <Settings/>Настройки проекта…
      </button>
    </div>
  </>;
}
