import {useState,type ReactNode} from "react";
import {mentionsWord} from "./presentation";
import {Link,useSearchParams} from "react-router-dom";
import {CircleDot, Flag, Gauge, Layers3, MapPin, MessageCircle, Radio, ScanLine, Tag} from "lucide-react";

type Bucket={label:string,value:number};
type Snapshot={total:number;fresh:number;negative:number;incidents:number;alerts:number;runs:number;cities:Bucket[];categories:Bucket[];sentiments:Bucket[];points:Bucket[]};
const fmt=(n:number)=>n.toLocaleString("ru-RU");
const dateLabel=(iso:string)=>iso.split("-").reverse().join(".");
export function overviewParams(source:URLSearchParams){
  const params=new URLSearchParams();
  for(const key of ["category","city","sentiment","day"]){
    const value=source.get(key);
    if(value)params.set(key,value);
  }
  return params;
}
export function Overview({data:d,labels,chart,filters}:{data:Snapshot,labels:Record<string,string>,chart:ReactNode,filters:URLSearchParams}){
  const [search]=useSearchParams();
  const [daily,setDaily]=useState(false);
  const dates=d.points;
  const period=dates.length
    ?[dates[0],...(dates.length>1?[dates[dates.length-1]]:[])].map(day=>dateLabel(day.label)).join(" — ")+" UTC"
    :filters.has("day")?`${dateLabel(filters.get("day")!)} UTC`:"Нет публикаций";
  const project=search.get("project");
  const mentions=(extra:Record<string,string>={})=>{
    const params=new URLSearchParams(filters);
    if(project)params.set("project",project);
    for(const [key,value] of Object.entries(extra))params.set(key,value);
    return params.size?`/mentions?${params}`:"/mentions";
  };
  const facet=(key:string,value:string)=>{
    const next=new URLSearchParams(filters);
    if(project)next.set("project",project);
    const selected=key==="sentiment"?next.get(key)?.toUpperCase()===value.toUpperCase():next.get(key)===value;
    if(selected)next.delete(key);else next.set(key,value);
    return {
      to:next.size?`/dashboard?${next}`:"/dashboard",
      "data-filter":key,
      "aria-current":selected?"true" as const:undefined,
    };
  };
  const share=d.total?Math.round(d.negative/d.total*100):null;
  const categories=[...d.categories].sort((a,b)=>b.value-a.value);
  return <section className="overview">
    <div className="overview-top">
      <article className="summary-tile"><div className="tile-title"><h2>Сводка мониторинга</h2><Radio size={17}/></div>
        <Link className="hero-value" to={mentions()}>{fmt(d.total)} <span>{mentionsWord(d.total)}</span></Link>
        <p className="hero-delta">{period}</p>
        <div className="metric-chips">{([
          [CircleDot,d.fresh,"За последние 24 часа",mentions({status:"Новая"})],
          [MessageCircle,d.negative,"Негативные",mentions({sentiment:"NEGATIVE"})],
          [Flag,d.incidents,"С событиями",mentions({events:"true"})]
        ] as const).map(([Icon,n,title,to])=>n
          ?<Link key={title} to={to}><Icon size={16}/><b>{fmt(n)}</b><span>{title}</span></Link>
          :<a key={title} aria-disabled="true"><Icon size={16}/><b>0</b><span>{title}</span></a>)}</div>
      </article>
      <article className="trend-tile"><div className="tile-title"><h2>Динамика упоминаний</h2></div>
        {dates.length?<><div className="trend-view" role="group" aria-label="Вид динамики">
          <button type="button" aria-pressed={!daily} onClick={()=>setDaily(false)}>График</button>
          <button type="button" aria-pressed={daily} onClick={()=>setDaily(true)}>По дням</button>
        </div>
        {daily?<div className="trend-days">
          {[...dates].reverse().map(({label,value})=><Link key={label} to={mentions({day:label})}
            aria-label={`${dateLabel(label)} UTC: ${fmt(value)} ${mentionsWord(value)}. Открыть ленту`}>
            <time dateTime={label}>{dateLabel(label)}</time><b>{fmt(value)}</b>
          </Link>)}
        </div>:<><div className="legend"><span>Всего</span><span>Негативные</span><span>Положительные</span></div>{chart}</>}
        </>:<p>{filters.size?"Измените фильтры, чтобы увидеть динамику.":"График появится после сбора первых публикаций."}</p>}
      </article>
      <article className="tone-tile"><div className="tile-title"><h2>Тональность</h2><Gauge size={17}/></div>
        <div className="tone-body"><div className="tone-list">{d.sentiments.map(b=><Link key={b.label} {...facet("sentiment",b.label)}><i data-tone={b.label}/>{labels[b.label]??b.label} <b>{fmt(b.value)}</b></Link>)}</div>
        <Link className="gauge" aria-label={`Доля негативных упоминаний: ${share===null?"нет данных":`${share}%`}`} {...facet("sentiment","NEGATIVE")}><svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="44"/><circle cx="50" cy="50" r="34"/><circle className="gauge-value" cx="50" cy="50" r="44" pathLength="100" strokeDasharray={`${share??0} 100`}/></svg><b>{share===null?"—":`${share}%`}<small>негативных</small></b></Link></div>
        <Link className="outline-action" to="/reports">Перейти к отчётам</Link>
      </article>
    </div>
    <div className="overview-middle">
      <article className="cities-tile"><div className="tile-title"><h2>География</h2><MapPin size={16}/></div>{d.cities.length?d.cities.map(b=><Link className="city-line" key={b.label} {...facet("city",b.label)}><i/>{b.label||"Не указан"}<b>{fmt(b.value)}</b></Link>):<p>Пока нет записей</p>}</article>
      <section className="topics"><div className="section-title"><h2>Темы публикаций <em>({categories.length})</em></h2></div><div className="notes">{categories.slice(0,2).map((b,i)=><Link className="note" key={b.label} {...facet("category",b.label)}><div>{i?<Layers3/>:<Tag/>}</div><strong>{b.label}</strong><small>{fmt(b.value)} {mentionsWord(b.value)}</small></Link>)}<Link className="note-add" to={mentions()}>Открыть ленту</Link></div>
        {categories.length>2&&<details className="other-topics"><summary>Остальные темы · {categories.length-2}</summary>{categories.slice(2).map(b=><Link className="stat" key={b.label} {...facet("category",b.label)}>{b.label}<b>{fmt(b.value)}</b></Link>)}</details>}
      </section>
    </div>
    <div className="section-title"><h2>Рабочее пространство</h2></div>
    <div className="work-tiles">{([[Layers3,"Источники","Настройки и состояние подключений","/sources"],[ScanLine,"История сбора",`Последних запусков: ${fmt(d.runs)}`,"/runs"],[MessageCircle,"Уведомления",`${fmt(d.alerts)} за выбранный период`,mentions({alerts:"true"})]] as const).map(([Icon,title,desc,to])=><Link to={to} key={title}><div><Icon size={18}/></div><strong>{title}</strong><span>{desc}</span></Link>)}</div>
  </section>;
}
