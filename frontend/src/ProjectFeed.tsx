import {useInfiniteQuery} from "@tanstack/react-query";
import {useState} from "react";
import {choices,Rating,type Feedback} from "./QualityDesk";
import {Link,useSearchParams} from "react-router-dom";
import {overviewParams} from "./Overview";
import {CreateIncident,incidentUrl,type Access} from "./Incidents";
import {ArrowLeft, BellRing, ChevronDown, Inbox, X} from "lucide-react";

type Post = {
  created:string; fingerprint:string;incident:number|null;feedback:Feedback|null;
  item:{source:string;version:number;sentiment:string;alert:boolean;body:string;link:string;method:string;
    identity:string[];context:string[];evidence:string[];events:string[];categories:string[];
    regions:string[];competitors:string[]};
};
type Cursor={before:string;key:string};
type Page={items:Post[];next:Cursor|null};
const tones:Record<string,string>={negative:"Негативная",positive:"Положительная",mixed:"Смешанная",neutral:"Нейтральная"};
const filterNames:Record<string,string>={q:"Поиск",city:"Регион",category:"Тема",day:"Дата UTC",alerts:"Уведомления",events:"Инциденты",status:"За сутки",sentiment:"Тональность"};

export default function ProjectFeed({path,tab,api,version,access}:{
  path:string;tab:number;api:(path:string)=>Promise<Page>;version:number;access:Access;
}){
  const [filters,setFilters]=useSearchParams();
  const [notice,setNotice]=useState("");
  const relevance=filters.get("relevance")??"";
  const index=filters.get("query_index");
  const back=overviewParams(filters);
  if(filters.has("project"))back.set("project",filters.get("project")!);
  const query=new URLSearchParams();
  if(tab===3){
    for(const [k,v] of filters)if(Object.hasOwn(filterNames,k))query.set(k==="status"?"fresh":k,k==="status"?"true":v);
    if(Object.hasOwn(choices,relevance))query.set("relevance",relevance);
    if(index!==null&&/^(?:[0-9]|[1-5][0-9])$/.test(index))query.set("query_index",index);
    const fingerprint=filters.get("fingerprint");
    if(fingerprint&&/^[a-f0-9]{64}$/.test(fingerprint))query.set("fingerprint",fingerprint);
    if(query.has("relevance")||query.has("query_index")||query.has("fingerprint"))query.set("version",filters.get("version")||String(version));
  }else query.set(tab===8?"events":"competitors","true");
  const term=query.get("q")?.trim();
  // The feed searches for a literal substring, including punctuation.
  const match=term&&term.length<=200 ? new RegExp(`(${term.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")})`,"iu") : null;
  const feed=useInfiniteQuery({
    queryKey:["feed",path,version,query.toString()],
    initialPageParam:null as Cursor|null,
    queryFn:({pageParam})=>{
      const params=new URLSearchParams(query);
      if(pageParam){params.set("before",pageParam.before);params.set("key",pageParam.key)}
      return api(`${path}/feed?${params}`);
    },
    getNextPageParam:page=>page.next??undefined,
    gcTime:0,
  });
  const items=feed.data?.pages.flatMap(page=>page.items)??[];
  return <section className="ob-card feed-panel">
    {tab===3&&<Link className="overview-back" to={back.size?`/dashboard?${back}`:"/dashboard"}><ArrowLeft size={16} aria-hidden="true"/> Вернуться к обзору</Link>}
    <div className="ob-line"><h2>Публикации</h2>
      {items.length>0&&<span className="loaded-count">Загружено: {items.length}</span>}
      {tab===3&&<select aria-label="Оценка публикаций" value={relevance} onChange={event=>{
        const value=event.target.value;
        if(value){filters.set("relevance",value);filters.set("version",String(version))}
        else{filters.delete("relevance");if(!filters.has("query_index")&&!filters.has("fingerprint"))filters.delete("version")}
        setNotice("");setFilters(filters);
      }}>
        <option value="">Любая оценка</option>
        {Object.entries(choices).map(([v,name])=><option key={v} value={v}>{name}</option>)}
      </select>}
      {tab===3&&<select aria-label="Тональность" value={filters.get("sentiment")?.toLowerCase()||""}
        onChange={event=>{
          const value=event.target.value;
          if(value)filters.set("sentiment",value);else filters.delete("sentiment");
          setFilters(filters);
        }}>
        <option value="">Любая тональность</option>
        {Object.entries(tones).map(([v,t])=><option key={v} value={v}>{t}</option>)}
      </select>}
    </div>
    {tab===3&&<div className="quality-note">
      <Link to={`/queries?project=${access.project}`}>Качество мониторинга</Link>
      {query.has("fingerprint")&&<Link to={`/sources?project=${access.project}&health_days=${Number(filters.get("health_days"))}`}>К диагностике источников</Link>}
      {query.has("version")&&<span>Сетевые публикации · версия {query.get("version")}</span>}
      {query.has("query_index")&&<button onClick={()=>{
        filters.delete("query_index");if(!relevance)filters.delete("version");setFilters(filters);
      }}>Запрос №{Number(index)+1} <X size={14} aria-label="Убрать фильтр"/></button>}
      <span role="status">{notice}</span>
    </div>}
    {tab===8&&<p className="event-note">Здесь собраны публикации с метками событий. Метка не означает, что инцидент подтверждён.</p>}
    {tab===3&&Array.from(filters).filter(([k])=>k!=="sentiment"&&Object.hasOwn(filterNames,k)).map(([k,v])=>{
      const hideValue=v==="true"&&["alerts","events","status"].includes(k);
      const label=filterNames[k]+(hideValue?"":` · ${v}`);
      return <button key={k} aria-label={`Удалить фильтр: ${label}`}
        onClick={()=>{filters.delete(k);setFilters(filters)}}>{label} <X size={14}/></button>;
    })}
    {feed.isLoading&&<p role="status">Загружаем публикации…</p>}
    {feed.isError&&<p role="alert">{feed.error.message} <button onClick={()=>feed.refetch()}>Повторить</button></p>}
    {!items.length&&feed.isSuccess&&<div className="empty-feed">
      <Inbox size={32} strokeWidth={1.4} aria-hidden="true"/>
      <p>{tab===8?"Публикаций с метками событий пока нет.":query.size?"Нет публикаций по этим условиям.":"В проекте ещё нет публикаций."}</p>
      {tab===3&&query.size>0&&<button onClick={()=>{setNotice("");setFilters(filters.has("project")?{project:filters.get("project")!}:{})}}>Показать все публикации</button>}
    </div>}
    {items.map(({created,item,fingerprint,incident,feedback})=><article key={fingerprint} className="ob-item">
      <div className="post-meta post-byline">
        <span className={"tone "+item.sentiment}>{tones[item.sentiment]||item.sentiment}</span>
        <time dateTime={created}>{new Date(created).toLocaleString("ru")}</time>
        {item.alert&&<BellRing size={15} role="img" aria-label="Уведомление"/>}
      </div>
      <p>{match?item.body.split(match).map((text,i)=>i%2?<mark key={i}>{text}</mark>:text):item.body}</p>
      {tab===8&&<div className="event-labels">{[...new Set(item.events)].map(tag=>
        <span key={tag}>Событие: {tag}</span>)}</div>}
      <div className="post-tags">{Array.from(new Set([...(tab===8?item.categories.map(t=>`Тема: ${t}`):[...item.events,...item.categories]),
        ...item.regions,...item.competitors])).map(tag=><span key={tag}>{tag}</span>)}</div>
      <div className="post-meta post-notes">
        <details>
          <summary>Основание анализа <ChevronDown size={16} aria-hidden="true"/></summary>
          <dl>
            <dt>Стратегия v{item.version}</dt><dd>{/^rules-v[12]$/.test(item.method)?`Локальные правила · ${item.method.slice(6)}`:item.method==="rules"?"Локальные правила":item.method}</dd>
            {item.identity.length>0&&<><dt>Идентификация</dt><dd>{item.identity.join(", ")}</dd></>}
            {item.context.length>0&&<><dt>Контекст</dt><dd>{item.context.join(", ")}</dd></>}
            {item.evidence.length>0&&<><dt>Свидетельства</dt><dd>{item.evidence.join(", ")}</dd></>}
          </dl>
        </details>
        {/^https?:\/\//i.test(item.link)?<a href={item.link} target="_blank" rel="noopener noreferrer">Источник</a>:<span>Импорт файла</span>}
      </div>
      {tab===3&&item.version===version&&item.source?.startsWith("https://")&&
        <Rating api={access.api} project={access.project} version={version} fingerprint={fingerprint}
          feedback={feedback} owner={access.owner} onSaved={setNotice}/>}
      {incident?<Link className="overview-back" to={incidentUrl(access.project,incident)}>Открыть инцидент №{incident}</Link>:
        access.write&&item.version===version&&<CreateIncident a={access} fingerprint={fingerprint} text={item.body}/>}
    </article>)}
    {feed.hasNextPage&&<button disabled={feed.isFetchingNextPage} onClick={()=>feed.fetchNextPage()}>Ещё публикации</button>}
  </section>;
}
