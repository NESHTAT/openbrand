import {useQuery} from "@tanstack/react-query";
import {useSearchParams} from "react-router-dom";
import {ChevronDown} from "lucide-react";
import {describe} from "./RiskDesk";
import "./center.css";

type Summary={projects:number;active:number;urgent:number;signals:number;gaps:number;unevaluated:number;
  incidents:number;overdue:number;mine:number;needs_assignment:number};
type Project={id:number;subject:string;state:string;priority:string|null;action:string|null;
  incidents:number;overdue:number;needs_assignment:number;signal:boolean;incident:number|null;earliest_due:string|null};
type Ticket={project:number;subject:string;id:number;title:string;overdue:boolean;available:boolean;
  responded:string|null;mine:boolean;due:string};
type Report={summary:Summary;as_of:string;working:number;items:Project[];matched:number;tickets:Ticket[];ticket_count:number};
type Props={uid:number;api:(path:string)=>Promise<Report>;visit:(project:number,path:string)=>void};
const priorities:Record<string,string>={urgent:"Срочно",attention:"Требует внимания",review:"Проверить"};
const shared={all:"Все",mine:"Мои инциденты",overdue:"Просроченные",unassigned:"Нужен ответственный"};
const projects={...shared,urgent:"Срочные проекты",active:"Сбор включён",signals:"Сигналы",gaps:"Проблемы сбора"};
const cases={...shared,working:"В работе"};
const time=(value:string)=>new Date(value).toLocaleString("ru-RU",{dateStyle:"short",timeStyle:"short"});
const size=10;

function destination(p:Project,filter:string){
  const suffix=`?project=${p.id}`;
  const signal=p.incident?`/incidents${suffix}&incident=${p.incident}`:`/analytics${suffix}`;
  if(["mine","overdue","unassigned"].includes(filter))return `/incidents${suffix}&queue=${filter}`;
  if(filter==="signals")return signal;
  if(filter==="gaps")return `/sources${suffix}`;
  if(p.overdue)return `/incidents${suffix}&queue=overdue`;
  if(p.signal&&p.priority==="urgent")return signal;
  if(p.needs_assignment)return `/incidents${suffix}&queue=unassigned`;
  if(p.signal)return signal;
  if(["collection_gap","incomplete","irregular_interval"].includes(p.state))return `/sources${suffix}`;
  if(p.earliest_due)return `/incidents${suffix}`;
  return `/dashboard${suffix}`;
}

function totals({summary:s,working}:Report){
  return [
    `Проектов: ${s.projects} · Сбор включён: ${s.active} · Срочных: ${s.urgent}`,
    `С сигналами: ${s.signals} · Проблемы сбора: ${s.gaps} · Без полной оценки: ${s.unevaluated}`,
    `Активных инцидентов: ${s.incidents} · В работе: ${working} · Просрочено без ответа: ${s.overdue}`,
    `Нужен ответственный: ${s.needs_assignment} · Назначено мне: ${s.mine}`
  ];
}

export default function MonitoringCenter({uid,api,visit}:Props){
  const [params,setParams]=useSearchParams();
  const mode=params.get("center");
  const queue=mode==="queue";
  const open=mode==="projects"||queue;
  const options=queue?cases:projects;
  const raw=params.get("focus")??"";
  const filter=Object.hasOwn(options,raw)?raw:"all";
  const offset=Number(params.get("offset"))||0;
  const start=Number.isSafeInteger(offset)&&offset>0&&offset<2147483647&&offset%size===0?offset:0;
  function show(view:string,focus="all",index=0){
    setParams(view?{center:view,focus,offset:String(index)}:{},{replace:true});
  }
  const q=useQuery({queryKey:["center",uid,mode,filter,start],enabled:open,gcTime:0,retry:false,
    queryFn:()=>api(`openbrand/portfolio?${queue?"queue":"focus"}=${filter}&size=${size}&offset=${start}`)});
  const report=q.isSuccess?q.data:null;
  const count=report?(queue?report.ticket_count:report.matched):0;
  const summary=report?.summary;
  const stamp=report?time(report.as_of):"";
  const note="Итоги по всем доступным проектам на момент проверки. Сигналы относятся к последнему плановому сбору, активные инциденты — ко всем версиям.";
  const text=report?[`OpenBrand · Центр мониторинга · ${stamp}`,...totals(report),note].join("\n\n"):"";
  return <section className="monitor-center">
    <button className="center-toggle" aria-expanded={open} aria-controls="center-body" onClick={()=>show(open?"":"projects")}>
      Центр мониторинга <ChevronDown size={18} aria-hidden="true"/>
    </button>
    <div id="center-body" hidden={!open}>
      {open&&<>
        <div className="center-tools">
          <button aria-pressed={!queue} onClick={()=>show("projects")}>Приоритеты проектов</button>
          <button aria-pressed={queue} onClick={()=>show("queue")}>Общая очередь</button>
          <select key={mode} aria-label={queue?"Фильтр общей очереди":"Фильтр приоритетов"} value={filter} onChange={e=>show(mode!,e.target.value)}>
            {Object.entries(options).map(([v,label])=><option key={v} value={v}>{label}</option>)}
          </select>
          <button disabled={q.isFetching} onClick={()=>void q.refetch()}>Обновить сводку</button>
        </div>
        {q.isError?<p role="alert">{q.error.message}</p>:!report||!summary?<p role="status">Проверяем проекты…</p>:<>
          <dl className="center-stats">
            {[["Проекты",summary.projects],["Срочные",summary.urgent],["С сигналами",summary.signals],
              ["Проблемы сбора",summary.gaps],["Инциденты",summary.incidents],["В работе",report.working],
              ["Просрочены",summary.overdue],["Без исполнителя",summary.needs_assignment]].map(([label,n])=>
              <div key={label}><dt>{label}</dt><dd>{n}</dd></div>)}
          </dl>
          <p>Сбор включён: {summary.active} · Без полной оценки: {summary.unevaluated} · Назначено мне: {summary.mine}</p>
          <p>{note} Фильтр меняет только список.</p>
          <div className="center-tools"><time>{stamp}</time>
            <a download="OpenBrand-portfolio.txt" href={`data:text/plain;charset=utf-8,${encodeURIComponent(text)}`}>Скачать итоги в TXT</a>
          </div>
          <h2>{queue?"Активные инциденты":"Проекты по срочности"} · {count}</h2>
          {!count?<p role="status">По этому фильтру ничего нет.</p>:start>=count?<p>Список изменился. Вернитесь к началу.</p>:
            queue?report.tickets.map(t=><button className="center-row" key={t.id} onClick={()=>visit(t.project,`/incidents?project=${t.project}&incident=${t.id}`)}>
              <strong>{t.subject} · №{t.project}</strong>
              <span>№{t.id} · {t.title}<small>{t.mine?"Назначено мне":t.available?"Исполнитель назначен":"Нужен ответственный"}</small></span>
              <span>{t.responded?"В работе":t.overdue?"Просрочен ответ":"Ждёт ответа"}<small>{t.responded?`Ответ: ${time(t.responded)}`:`Срок: ${time(t.due)}`}</small></span>
            </button>):report.items.map(p=><button className="center-row" key={p.id} onClick={()=>visit(p.id,destination(p,filter))}>
              <strong>{p.subject} · №{p.id}<small>{p.priority?priorities[p.priority]:"Без приоритета"}</small></strong>
              <span>{filter==="signals"?"Проверить сигнал":filter==="gaps"?"Проверить сбор":filter==="mine"?"Открыть мои инциденты":
                filter==="unassigned"?"Проверить назначения":p.action??"Открыть обзор"}<small>{describe(p.state)}</small></span>
              <span>Инцидентов: {p.incidents}<small>Просрочено: {p.overdue} · Без исполнителя: {p.needs_assignment}</small></span>
            </button>)}
          {(start>0||count>size)&&<div className="center-tools">
            <button disabled={!start} onClick={()=>show(mode!,filter,start>=count?0:start-size)}>{start>=count?"В начало":"Назад"}</button>
            {start<count&&<span>{start+1}–{Math.min(start+size,count)} из {count}</span>}
            <button disabled={start+size>=count} onClick={()=>show(mode!,filter,start+size)}>Далее</button>
          </div>}
        </>}
      </>}
    </div>
  </section>;
}
