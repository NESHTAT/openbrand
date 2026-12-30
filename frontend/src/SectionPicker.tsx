import {useLayoutEffect, useRef, useState} from "react";
import {Check, Search, Star, X, type LucideIcon} from "lucide-react";
import {useLocation, useNavigate} from "react-router-dom";
import SectionPlate from "./SectionPlate";
import SignalPlate from "./SignalPlate";

const descriptions:Record<string,string>={
  "/projects":"Центр мониторинга, общая очередь инцидентов и выбор проекта.",
  "/dashboard":"Аудит проекта, динамика упоминаний, тональность и география публикаций.",
  "/objects":"Название, цели мониторинга и правила отбора публикаций.",
  "/mentions":"Лента публикаций с фильтрами и ссылками на источники.",
  "/sources":"Подключения, диагностика ошибок и перерывов между сборами.",
  "/queries":"Эффективность запросов, подсказки для исключений и проверка правил.",
  "/strategy":"Профиль объекта, запросы, источники и история версий.",
  "/analytics":"Публикации по дням, темам и регионам.",
  "/incidents":"Очередь проверок, ответственные, сроки и публикации с метками событий.",
  "/competitors":"Сравнение репутации, общие сюжеты и возможные конкуренты.",
  "/assistant":"Локальная сводка или анализ через подключённый корпоративный AI.",
  "/reports":"Сводка проекта в PDF, Excel и Word, а также архив упоминаний.",
  "/runs":"Пробный сбор, запуск мониторинга и журнал проверок.",
  "/settings":"Интервал сбора, лимиты, сроки хранения и уведомления.",
  "/admin":"Ваша роль и количество активных и приостановленных проектов.",
  "/profile":"Личные данные, пароль, восстановление доступа и сеансы.",
};

type Entry = readonly [string, string, LucideIcon];
const normalize = (s:string) => s.toLowerCase().replaceAll("ё","е");

export function filterSections(entries: Entry[], query:string) {
  const words = normalize(query.trim()).split(/\s+/);
  return entries.filter(([,title])=>words.every(word=>normalize(title).includes(word)));
}

function loadPins(key:string, entries:Entry[]) {
  try {
    const saved:unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    if (Array.isArray(saved)) return entries.map(([path])=>path).filter(path=>saved.includes(path));
  } catch { /* Invalid preferences shouldn't block navigation. */ }
  return [];
}

export default function SectionPicker({entries, userId, close}:{entries:Entry[];userId:number;close:()=>void}) {
  const key = `openbrand:sections:${userId}`;
  const [pins,setPins] = useState(()=>loadPins(key,entries));
  const [saveError,setSaveError] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const pointerSelection = useRef(false);
  const [query,setQuery] = useState("");
  const [index,setIndex] = useState(0);
  const navigate = useNavigate();
  const {pathname} = useLocation();
  const matches = filterSections(entries,query);
  const ordered = (paths:string[]) => matches.slice().sort(([a],[b])=>Number(paths.includes(b))-Number(paths.includes(a)));
  const results = ordered(pins);
  const selected = results[index];
  function toggle(path:string) {
    const next = pins.includes(path) ? pins.filter(p=>p!==path) : [...pins,path];
    try {
      localStorage.setItem(key,JSON.stringify(next));
      setSaveError(false);
    } catch {
      setSaveError(true);
      return;
    }
    setPins(next);
    setIndex(ordered(next).findIndex(([p])=>p===path));
    input.current?.focus({preventScroll:true});
  }
  useLayoutEffect(()=>{
    const node = dialog.current!;
    node.showModal();
    return ()=>node.close();
  },[]);
  useLayoutEffect(()=>{
    if(pointerSelection.current){pointerSelection.current=false;return}
    dialog.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({block:"nearest"});
  },[index,query,pins]);
  function choose(path:string) {
    close();
    // Browser history can advance before the router finishes rendering the new page.
    if (path!==window.location.pathname) navigate(path);
  }
  return <dialog className="section-picker" ref={dialog} aria-label="Быстрый переход"
    onCancel={close} onClick={e=>{if(e.target===e.currentTarget) close()}}>
    <div className="picker-search">
      <Search size={20} aria-hidden="true"/>
      <input ref={input} role="combobox" aria-label="Поиск раздела" placeholder="Куда перейти?"
        aria-haspopup="grid" aria-keyshortcuts="Alt+Enter"
        aria-expanded="true" aria-controls="section-results" autoComplete="off"
        aria-activedescendant={selected?`section-${index}`:undefined}
        value={query} onChange={e=>{setQuery(e.target.value);setIndex(0)}}
        onKeyDown={e=>{
          if (e.nativeEvent.isComposing || !results.length) return;
          if (e.key==="Enter" && selected) {
            e.preventDefault();
            if (e.altKey) { if (!e.repeat) toggle(selected[0]); }
            else choose(selected[0]);
          }
          if (e.key==="ArrowDown" || e.key==="ArrowUp") {
            e.preventDefault();
            setIndex((index + (e.key==="ArrowDown"?1:-1) + results.length)%results.length);
          }
        }}/>
      {query&&<button className="picker-clear" onClick={()=>{
        setQuery("");setIndex(0);input.current?.focus();
      }}>Сбросить</button>}
      <button aria-label="Закрыть переход" onClick={close}><X size={18}/></button>
    </div>
    <div className="picker-body">
    <div role="grid" id="section-results" aria-label="Разделы">
      {results.map(([path,title,Icon],i)=>{
        const pinned = pins.includes(path);
        const action = pinned?"Открепить":"Закрепить";
        return <div key={path} id={`section-${i}`} role="row" aria-selected={i===index}
          onPointerMove={e=>{
            if(e.pointerType==="mouse"&&i!==index&&(e.movementX||e.movementY)){
              pointerSelection.current=true;
              setIndex(i);
            }
          }}>
          <div role="gridcell" aria-current={path===pathname?"page":undefined} onClick={()=>choose(path)}>
            <Icon size={17}/>{title}{path===pathname&&<Check size={16}/>}
          </div>
          <div role="gridcell">
            <button type="button" aria-label={`${action}: ${title}`} aria-pressed={pinned}
              title={`${action} · Alt+Enter`} onClick={()=>toggle(path)}>
              <Star size={16} fill={pinned?"currentColor":"none"}/>
            </button>
          </div>
        </div>;
      })}
    </div>
    {selected&&<div className="picker-preview" key={selected[0]}>
      {selected[0]==="/profile"?<SignalPlate/>:<SectionPlate path={selected[0]}/>}
      <strong>{selected[1]}</strong>
      <span>{descriptions[selected[0]]}</span>
    </div>}
    </div>
    {saveError&&<p role="alert">Не удалось сохранить выбор в браузере.</p>}
    {!results.length&&<p role="status">Раздел не найден</p>}
    <div className="picker-keys">
      <span><kbd>↑</kbd> <kbd>↓</kbd> Выбор</span>
      <span><kbd>Enter</kbd> Перейти</span>
      <span><kbd>Alt + Enter</kbd> {selected&&pins.includes(selected[0])?"Открепить":"Закрепить"}</span>
      <span><kbd>Esc</kbd> Закрыть</span>
    </div>
  </dialog>;
}
