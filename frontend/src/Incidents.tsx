import {useEffect,useRef,useState} from "react";
import {Link,useNavigate,useSearchParams} from "react-router-dom";
import {useInfiniteQuery,useMutation,useQuery,useQueryClient} from "@tanstack/react-query";
import {safeUrl} from "./CompanyEvidence";
import "./incidents.css";

type Api=(path:string,body?:unknown)=>Promise<any>;
export type Access={api:Api;project:number;version:number;uid:number;owner:boolean;write:boolean};
type Person={id:number;name:string};
type Card={id:number;title:string;version:number;revision:number;assignee:number|null;assignee_available:boolean;
  due:string;overdue:boolean;missed_deadline:boolean;status:string;closed:string|null;responded:string|null;run:number|null};
type Detail=Card & {
  history:{revision:number;action:string;actor:number|null;assignee:number|null;note:string;created:string}[];
  evidence:{excerpt?:string;link?:string;created:string;warning?:{items:{examples:{excerpt:string}[]}[]};
    signal?:{examples?:{excerpt:string;link:string|null}[]}}|null;
  matches:{run:number;reasons:string[]}[];
};
type Queue={items:Card[];before:number|null;workload:{active:number;overdue:number;working:number;needs_assignment:number}};
type Totals={responded:number;on_time:number;median_seconds:number|null};
type Metrics={overall:Totals & {total:number;overdue:number;pending:number;on_time_share:number|null};
  retention_limited:boolean;retention_days:number;responders?:(Totals & {actor:number})[]};
type Rule={revision:number;version:number;triggers:string[];assignee:number|null;response_minutes:number;remind_minutes:number;group_minutes:number};
const labels:Record<string,string>={open:"Ждёт ответа",working:"В работе",resolved:"Решён",dismissed:"Отклонён",
  create:"Создание",assign:"Назначение",start:"Начало работы",resolve:"Решение",dismiss:"Отклонение"};
const reasons:Record<string,string>={escalate:"Срочная проверка растущего негатива",watch:"Рост негативного сюжета",
  negative_shift:"Рост доли негатива",volume_spike:"Всплеск упоминаний"};
const time=(value:string)=>new Date(value).toLocaleString("ru-RU",{dateStyle:"short",timeStyle:"short"});
const endpoint=(a:Access)=>`openbrand/projects/${a.project}/incidents`;
const key=(a:Access)=>["incidents",a.project,a.uid,a.version];
export const incidentUrl=(project:number,id:number)=>`/incidents?project=${project}&incident=${id}`;
const options={retry:false,gcTime:0,refetchOnWindowFocus:false};
const duration=(s:number|null)=>s===null?"—":s<60?`${Math.round(s)} с`:`${Math.round(s/60)} мин`;

function usePeople(a:Access){
  return useQuery<Person[]>({...options,enabled:a.owner,queryKey:[...key(a),"people"],
    queryFn:()=>a.api(`${endpoint(a)}/assignees`)});
}
function person(a:Access,people:Person[]|undefined,id:number|null){
  if(!id)return "Не назначен";
  return id===a.uid?"Вы":people?.find(p=>p.id===id)?.name||`Участник №${id}`;
}
function Assignee({a,initial,empty}:{a:Access;initial?:number|null;empty?:string}){
  const people=usePeople(a);
  const list=a.owner?people.data??[]:[{id:a.uid,name:"Вы"}];
  return <label>Ответственный
    <select name="assignee" defaultValue={initial??""} required={!empty} key={list.map(p=>p.id).join()}>
      <option value="">{empty||"Выберите участника"}</option>
      {initial&&!list.some(p=>p.id===initial)&&<option value={initial}>Недоступен · №{initial}</option>}
      {list.map(p=><option key={p.id} value={p.id}>{person(a,list,p.id)} · №{p.id}</option>)}
    </select>
    {people.isError&&<span role="alert">Не удалось загрузить список операторов.</span>}
  </label>;
}
function Timing({rule}:{rule?:Rule}){
  return <>
    <label>Срок ответа, мин<input name="response" type="number" min={1} max={10080} required defaultValue={rule?.response_minutes??60}/></label>
    <label>Напомнить за, мин<input name="remind" type="number" min={0} max={1440} required defaultValue={rule?.remind_minutes??15}/></label>
  </>;
}
function settings(f:FormData){
  return {assignee:Number(f.get("assignee"))||null,response_minutes:Number(f.get("response")),remind_minutes:Number(f.get("remind"))};
}
function useChange(a:Access,id?:number){
  const cache=useQueryClient();
  return useMutation<Card,Error,object>({
    mutationFn:body=>a.api(endpoint(a)+(id?`/${id}`:""),body),
    onSuccess:()=>{
      void cache.invalidateQueries({queryKey:["incidents",a.project]});
      void cache.invalidateQueries({queryKey:["incident-notices",a.uid]});
      void cache.invalidateQueries({queryKey:["feed",`openbrand/projects/${a.project}`]});
    },
  });
}

export function CreateIncident({a,fingerprint,text}:{a:Access;fingerprint:string;text:string}){
  const [open,setOpen]=useState(false);
  const save=useChange(a);
  const navigate=useNavigate();
  const trigger=useRef<HTMLButtonElement>(null);
  return <div className="case-ui case-create">
    <button ref={trigger} hidden={open} onClick={()=>setOpen(true)}>Создать инцидент</button>
    {open&&<form onSubmit={e=>{
      e.preventDefault();
      const f=new FormData(e.currentTarget);
      save.mutate({title:f.get("title"),fingerprint,version:a.version,...settings(f)},
        {onSuccess:item=>navigate(incidentUrl(a.project,item.id))});
    }}>
      <label>Название инцидента<input autoFocus name="title" required pattern=".*\S.*" maxLength={180}
        defaultValue={text.trim().replace(/\s+/g," ").slice(0,120)}/></label>
      <div className="case-fields"><Assignee a={a} empty="Без назначения"/><Timing/></div>
      <p>Срок отсчитывается с создания. При просрочке уведомление получит и владелец проекта.</p>
      <div className="case-actions">
        <button className="ob-primary" disabled={save.isPending}>{save.isPending?"Создаём…":"Создать карточку"}</button>
        <button type="button" disabled={save.isPending} onClick={()=>{setOpen(false);save.reset();requestAnimationFrame(()=>trigger.current?.focus())}}>Отмена</button>
      </div>
      {save.isError&&<p role="alert">{save.error.message}</p>}
    </form>}
  </div>;
}

function Decision({a,item}:{a:Access;item:Detail}){
  const save=useChange(a,item.id);
  const mine=item.assignee===a.uid;
  const canStart=item.status==="open"&&(!item.assignee_available||mine);
  return <>
    {a.owner&&<form className="case-actions" onSubmit={e=>{
      e.preventDefault();
      const assignee=Number(new FormData(e.currentTarget).get("assignee"));
      save.mutate({action:"assign",revision:item.revision,assignee});
    }}>
      <Assignee a={a} initial={item.assignee}/>
      <button disabled={save.isPending}>Назначить</button>
    </form>}
    {canStart&&<button className="ob-primary" disabled={save.isPending}
      onClick={()=>save.mutate({action:"start",revision:item.revision})}>Взять в работу</button>}
    {(a.owner||mine)&&<form onSubmit={e=>{
      e.preventDefault();
      const action=(e.nativeEvent as SubmitEvent).submitter?.getAttribute("value");
      if(action)save.mutate({action,revision:item.revision,note:new FormData(e.currentTarget).get("note")});
    }}>
      <label>Результат проверки<textarea required name="note" maxLength={1000} rows={2} placeholder="Что выяснили и какие меры приняли"/></label>
      <div className="case-actions">
        {item.status==="working"&&<button disabled={save.isPending} className="ob-primary" value="resolve">Отметить решённым</button>}
        <button disabled={save.isPending} value="dismiss">Отклонить инцидент</button>
      </div>
    </form>}
    {save.isError&&<p role="alert">{save.error.message}</p>}
  </>;
}

function CaseView({a,id}:{a:Access;id:number}){
  const people=usePeople(a);
  const q=useQuery<Detail>({...options,queryKey:[...key(a),"detail",id],queryFn:()=>a.api(`${endpoint(a)}/${id}`)});
  const title=useRef<HTMLHeadingElement>(null);
  useEffect(()=>{title.current?.focus()},[id]);
  const item=q.data,source=safeUrl(item?.evidence?.link??null);
  return <section className="ob-card case-ui">
    <Link to={`/incidents?project=${a.project}`}>Все инциденты</Link>
    <h2 tabIndex={-1} ref={title}>Инцидент №{id}</h2>
    {q.isError?<p role="alert">{q.error.message}</p>:!item?<p role="status">Загружаем карточку…</p>:<>
      <h3>{item.title}</h3>
      <p role="status"><strong>{labels[item.status]}</strong> · {person(a,people.data,item.assignee)}
        {item.assignee&&!item.assignee_available&&" (недоступен)"} · Стратегия v{item.version}</p>
      <p>Срок первого ответа: {time(item.due)}{item.responded&&` · Ответ: ${time(item.responded)}`}
        {item.missed_deadline&&<strong> · Срок нарушен</strong>}</p>
      {!item.evidence?<p>Основание больше не доступно в архиве.</p>:<blockquote>
        {item.evidence.excerpt||`Сигнал сбора №${item.run}`} · {time(item.evidence.created)}
        {source&&<> · <a href={source.href} target="_blank" rel="noopener noreferrer">{source.hostname}</a></>}
        {(item.evidence.warning?.items?.[0]?.examples??item.evidence.signal?.examples??[]).slice(0,3).map((e,i)=><p key={i}>{e.excerpt}</p>)}
      </blockquote>}
      {item.matches.length>0&&<details><summary>Связанные сигналы · {item.matches.length}</summary>
        {item.matches.map(m=><p key={m.run}>Сбор №{m.run} · {m.reasons.map(r=>reasons[r]).join(", ")}</p>)}
      </details>}
      {a.write&&!item.closed&&<Decision key={item.revision} a={a} item={item}/>}
      <h3>История решений</h3>
      {item.history.map(h=><div key={h.revision} className="case-log">
        <small>{time(h.created)} · {h.actor?person(a,people.data,h.actor):"Автоматически"}</small>
        <div>{labels[h.action]}{["create","assign"].includes(h.action)&&` · ${person(a,people.data,h.assignee)}`}</div>
        {h.note&&<p>{h.note}</p>}
      </div>)}
    </>}
  </section>;
}

function Automation({a}:{a:Access}){
  const path=`openbrand/projects/${a.project}/incident-rules`;
  const cache=useQueryClient();
  const ruleKey=[...key(a),"rule"];
  const q=useQuery<Rule>({...options,queryKey:ruleKey,queryFn:()=>a.api(path)});
  const preview=useMutation<{examined:number;matches:unknown[]},Error,Rule>({mutationFn:r=>a.api(path+"/preview",r)});
  const save=useMutation<Rule,Error,Rule>({mutationFn:r=>a.api(path,r),onSuccess:r=>cache.setQueryData(ruleKey,r)});
  const rule=q.data;
  if(q.isError)return <p role="alert">{q.error.message}</p>;
  if(!rule)return <p>Загружаем правило…</p>;
  if(rule.version!==a.version)return <p role="alert">Версия изменилась. Откройте проект заново.</p>;
  return <form key={rule.revision} onChange={()=>{save.reset();preview.reset()}} onSubmit={e=>{
    e.preventDefault();
    const f=new FormData(e.currentTarget);
    const values={...rule,...settings(f),triggers:f.getAll("trigger").map(String),group_minutes:Number(f.get("group"))};
    if((e.nativeEvent as SubmitEvent).submitter?.getAttribute("value")==="save")save.mutate(values);
    else preview.mutate(values);
  }}>
    <p>Создавать карточку при плановом сборе в версии {rule.version}. Чтобы отключить правило, снимите все отметки и сохраните.</p>
    <div className="case-triggers">{Object.entries(reasons).map(([v,label])=><label key={v} className="case-check">
      <input type="checkbox" name="trigger" value={v} defaultChecked={rule.triggers.includes(v)}/>{label}
    </label>)}</div>
    <div className="case-fields">
      <Assignee a={a} initial={rule.assignee} empty="Владелец проекта"/>
      <Timing rule={rule}/>
      <label>Объединять повторы, мин<input name="group" type="number" min={0} max={1440} required defaultValue={rule.group_minutes}/></label>
    </div>
    <p>Ноль отключает напоминание или объединение. При просрочке уведомление получит и владелец.</p>
    <div className="case-actions">
      <button disabled={preview.isPending||save.isPending} value="preview">Проверить на сборах</button>
      <button disabled={preview.isPending||save.isPending} value="save" className="ob-primary">Сохранить правило</button>
    </div>
    <div role="status">{save.isSuccess?`Правило сохранено · ${rule.triggers.length?"включено":"выключено"}`:
      preview.data&&`Совпадений: ${preview.data.matches.length} из ${preview.data.examined}. Карточки не создавались.`}</div>
    {(save.error||preview.error)&&<p role="alert">{(save.error||preview.error)?.message}</p>}
  </form>;
}

function Performance({a,people}:{a:Access;people?:Person[]}){
  const [days,setDays]=useState(7);
  const q=useQuery<Metrics>({...options,queryKey:[...key(a),"metrics",days],queryFn:()=>a.api(`${endpoint(a)}/metrics?days=${days}`)});
  const m=q.data?.overall;
  return <>
    <label>Созданы за<select value={days} onChange={e=>setDays(Number(e.target.value))}>
      {[7,30,90].map(n=><option key={n} value={n}>{n} дней</option>)}
    </select></label>
    {q.isError?<p role="alert">{q.error.message}</p>:!m?<p>Считаем…</p>:<>
      <p>Всего: {m.total} · Ответили: {m.responded} · Просрочено без ответа: {m.overdue} · Ещё есть время: {m.pending}</p>
      <p>В срок: {m.on_time_share===null?"—":`${Math.round(m.on_time_share*100)}%`} · Медиана первого ответа: {duration(m.median_seconds)}</p>
      <p>В расчёт доли входят ответы и просрочки без ответа. Учитывается тот, кто первым взял карточку в работу или отклонил её.</p>
      {q.data?.retention_limited&&<p>История ограничена сроком хранения: {q.data.retention_days} дн.</p>}
      {q.data?.responders?.map(r=><p key={r.actor}>{person(a,people,r.actor)} · В срок: {r.on_time} из {r.responded} · Медиана: {duration(r.median_seconds)}</p>)}
    </>}
  </>;
}

const filters:Record<string,string>={active:"Активные",mine:"Мои активные",overdue:"Просроченные",unassigned:"Нужен ответственный",working:"В работе",resolved:"Решённые",dismissed:"Отклонённые"};
function QueueView({a}:{a:Access}){
  const [params,setParams]=useSearchParams();
  const filter=params.get("queue")??"";
  const state=Object.hasOwn(filters,filter)?filter:"active";
  const [panel,setPanel]=useState("");
  const people=usePeople(a);
  const query=["mine","overdue","unassigned"].includes(state)?`${state}=true`:`state=${state}`;
  const q=useInfiniteQuery({...options,queryKey:[...key(a),"queue",state],initialPageParam:null as number|null,
    queryFn:({pageParam}):Promise<Queue>=>a.api(`${endpoint(a)}?${query}${pageParam?`&before=${pageParam}`:""}`),
    getNextPageParam:page=>page.before??undefined,refetchInterval:60000});
  const load=q.data?.pages[0].workload;
  return <section className="ob-card case-ui">
    <div className="case-actions"><h2>Инциденты</h2>
      <select aria-label="Показать инциденты" value={state} onChange={e=>{
        params.set("queue",e.target.value);setParams(params,{replace:true});
      }}>
        {Object.entries(filters).map(([v,t])=><option value={v} key={v}>{t}</option>)}
      </select>
    </div>
    {load&&<dl className="case-stats">{[["Активные",load.active],["В работе",load.working],["Просрочены",load.overdue],["Без ответственного",load.needs_assignment]].map(([k,v])=>
      <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
    {q.isError?<p role="alert">{q.error.message}</p>:q.isPending?<p role="status">Загружаем очередь…</p>:
      !load?.active&&state==="active"?<p>Активных инцидентов нет. Выберите «Создать инцидент» у публикации в ленте.</p>:
      !q.data.pages[0].items.length?<p>По этому фильтру карточек нет.</p>:
      q.data.pages.flatMap(page=>page.items).map(i=><Link className="case-row" key={i.id} to={incidentUrl(a.project,i.id)}>
        <strong>№{i.id} · {i.title}</strong>
        <span>{labels[i.status]} · {person(a,people.data,i.assignee)}{i.assignee&&!i.assignee_available&&" (недоступен)"}</span>
        <span>{i.responded?"Ответ":"Срок"}: {time(i.responded??i.due)}{i.missed_deadline&&" · Срок нарушен"}</span>
      </Link>)}
    {q.hasNextPage&&<button disabled={q.isFetchingNextPage} onClick={()=>void q.fetchNextPage()}>Ещё инциденты</button>}
    <div className="case-actions">
      <button aria-expanded={panel==="stats"} onClick={()=>setPanel(panel==="stats"?"":"stats")}>Время реакции</button>
      {a.owner&&<button aria-expanded={panel==="rule"} onClick={()=>setPanel(panel==="rule"?"":"rule")}>Автоматическая эскалация</button>}
    </div>
    {panel==="stats"&&<Performance a={a} people={people.data}/>}
    {panel==="rule"&&<Automation a={a}/>}
  </section>;
}

export default function Incidents({a}:{a:Access}){
  const [params]=useSearchParams();
  const id=Number(params.get("incident"));
  return Number.isSafeInteger(id)&&id>0?<CaseView key={id} a={a} id={id}/>:<QueueView a={a}/>;
}

const kinds:Record<string,string>={assigned:"Назначен инцидент",unassigned:"Нужен ответственный",due_soon:"Скоро срок ответа",overdue:"Срок ответа нарушен"};
type Notice={id:number;incident:number;project:number;kind:string;due:string;title:string};
export function IncidentNotice({uid,api}:{uid:number;api:Api}){
  const cache=useQueryClient();
  const notices=["incident-notices",uid];
  const path="openbrand/incident-notices";
  const q=useQuery<Notice[]>({...options,queryKey:notices,queryFn:()=>api(path),refetchInterval:30000});
  const read=useMutation({mutationFn:(id:number)=>api(`${path}/${id}/read`,{}),
    onSuccess:()=>cache.invalidateQueries({queryKey:notices})});
  const item=q.data?.[0];
  if(!item||q.isError)return null;
  return <aside className="case-ui case-notice" aria-label="Уведомления об инцидентах">
    <div role="status">{kinds[item.kind]} · {time(item.due)}
      <Link to={incidentUrl(item.project,item.incident)} target="_blank" rel="noopener noreferrer">№{item.incident} · {item.title}</Link>
    </div>
    <button disabled={read.isPending} onClick={()=>read.mutate(item.id)}>Прочитано</button>
    {read.isError&&<span role="alert">{read.error.message}</span>}
  </aside>;
}
