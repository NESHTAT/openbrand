import {useId,useLayoutEffect,useRef,useState} from "react";

type RecordRef={fingerprint:string;created:string;link:string|null};
type Stage={time:string;fingerprints:string[]};
type Spread={
  published:Stage[];observed:Stage[];
  copies:{items:(RecordRef & {published:string|null;source:string})[];truncated:boolean};
};
type Edge={
  source:string;target:string;relation:string;mentions:number;hosts:number;
  examples:(RecordRef & {host:string;excerpts:string[]})[];
};
type ConnectionData={
  status:string;coverage:string;days:number;examined:number;truncated?:boolean;graph_truncated?:boolean;
  nodes:{id:string;label:string;kind:string}[];edges:Edge[];
};
type Story={
  anchor:string;terms:string[];excerpt:string;total:number;negative:number;
  timeline:{day:string;total:number;negative:number}[];
  mentions?:(RecordRef & {excerpt:string;feed_host:string|null})[];
  propagation?:Spread;
};
type StoryData={examined:number;truncated:boolean;ungrouped:number;items:Story[]};

export function safeUrl(link:string|null){
  if(!link||!/^https?:\/\//i.test(link))return;
  try{
    const url=new URL(link);
    if(!url.username&&!url.password)return url;
  }catch{return}
}

function source(record:RecordRef,fallback:string|null){
  const url=safeUrl(record.link);
  const date=new Date(record.created).toLocaleString("ru-RU",{timeZone:"UTC"});
  return <span className="evidence-note">
    {url?<a href={url.href} target="_blank" rel="noopener noreferrer">{url.hostname}</a>
      :fallback||"Без ссылки"} · Дата сбора: <time dateTime={record.created}>{date} UTC</time>
  </span>;
}

const kinds:Record<string,string>={
  project:"Объект проекта",organizations:"Организация",speakers:"Персона",
  themes:"Тема",story:"Сюжет",host:"Домен"
};
const relations:Record<string,string>={
  on_host:"На сайте",in_story:"В сюжете",co_mention:"Вместе в тексте"
};
function Evidence({edge,labels}:{edge:Edge;labels:Map<string,string>}){
  return <article className="evidence-item">
    <strong>{labels.get(edge.source)} — {labels.get(edge.target)}</strong>
    <p>{relations[edge.relation]??"Упоминание"}
      {" · "}Упоминаний: {edge.mentions} · Доменов: {edge.hosts}</p>
    {edge.examples.map(example=><p key={example.fingerprint}>
      {source(example,example.host)}<br/>{example.excerpts.join(" … ")}
    </p>)}
    {!edge.examples.length&&<p>Примеры публикаций недоступны.</p>}
  </article>;
}

function ConnectionTree({data,labels}:{data:ConnectionData;labels:Map<string,string>}){
  const [focus,setFocus]=useState(()=>data.nodes.find(n=>n.kind==="project")?.id??data.edges[0].source);
  const [index,setIndex]=useState(0);
  const detailId=useId();
  const activeBranch=useRef<HTMLButtonElement>(null);
  const moveFocus=useRef(false);
  // Edges are undirected. Never invent a link to the project when it isn't a node.
  const adjacent=data.edges.filter(e=>e.source===focus||e.target===focus);
  const neighbor=(e:Edge)=>e.source===focus?e.target:e.source;
  const selected=adjacent[index];
  const start=Math.floor(index/5)*5;
  const end=Math.min(start+5,adjacent.length);
  useLayoutEffect(()=>{
    if(moveFocus.current)activeBranch.current?.focus();
    moveFocus.current=false;
  },[focus,index]);
  function pageTo(next:number){
    moveFocus.current=true;
    setIndex(next);
  }
  function center(id:string){
    setFocus(id);
    setIndex(0);
  }
  return <section className="connection-tree" aria-label="Карта упоминаний">
    <label>Центр карты
      <select value={focus} onChange={event=>center(event.target.value)}>
        {data.nodes.map(n=><option key={n.id} value={n.id}>{kinds[n.kind]??"Объект"} · {n.label}</option>)}
      </select>
    </label>
    <div className="connection-plot">
      <div className="connection-root">
        <strong>{labels.get(focus)}</strong>
        <small>Связей на карте: {adjacent.length}</small>
      </div>
      <div className="connection-branches" role="group" aria-label="Связанные объекты">
        {adjacent.slice(start,end).map((edge,i)=>
          <button type="button" key={`${edge.source}/${edge.target}`} aria-pressed={index===start+i}
            ref={index===start+i?activeBranch:undefined}
            aria-controls={detailId} onClick={()=>setIndex(start+i)}>
            <span>{relations[edge.relation]??"Упоминание"}</span>
            <strong>{labels.get(neighbor(edge))}</strong>
            <b aria-label={`Упоминаний: ${edge.mentions}`}>{edge.mentions}</b>
          </button>)}
      </div>
    </div>
    {adjacent.length>5&&<div className="connection-pages">
      <button disabled={!start} onClick={()=>pageTo(start-5)}>Назад</button>
      <span>{start+1}–{end} из {adjacent.length}</span>
      <button disabled={end===adjacent.length} onClick={()=>pageTo(end)}>Далее</button>
    </div>}
    <div id={detailId} aria-live="polite" aria-atomic="true">
      {selected&&<>
        <Evidence edge={selected} labels={labels}/>
        <button type="button" className="connection-pivot" onClick={()=>{moveFocus.current=true;center(neighbor(selected))}}>
          В центр карты: {labels.get(neighbor(selected))}
        </button>
      </>}
    </div>
  </section>;
}

export function Connections({data}:{data:ConnectionData}){
  const [cap,more]=useState(5);
  const [map,setMap]=useState(true);
  if(data.status==="archive_changed")return <p role="status">Архив изменился. Обновите раздел.</p>;
  const labels=new Map(data.nodes.map(node=>[node.id,node.label]));
  return <div className="evidence-list">
    <p className="evidence-note">За {data.days} дн. проверено записей: {data.examined}. Учитываются только завершённые сутки по UTC. Совместные упоминания не доказывают деловых связей.
      {data.coverage!=="complete"&&" Охват неполный."}
      {data.truncated&&" Учтены только последние записи."}
      {data.graph_truncated&&" Показана часть связей."}
    </p>
    {!data.edges.length&&<p>В этой выборке недостаточно данных для отображения связей.</p>}
    {data.edges.length>0&&<>
      <div role="group" className="connection-view" aria-label="Вид связей">
        <button aria-pressed={map} onClick={()=>setMap(true)}>Карта</button>
        <button aria-pressed={!map} onClick={()=>setMap(false)}>Список</button>
      </div>
      {map?<ConnectionTree data={data} labels={labels}/>:<>
        {data.edges.slice(0,cap).map(edge=><Evidence key={`${edge.source}/${edge.target}`} edge={edge} labels={labels}/>)}
        {data.edges.length>cap&&<button onClick={()=>more(cap+5)}>Ещё связи</button>}
      </>}
    </>}
  </div>;
}

function SpreadMap({spread,mentions}:{spread:Spread;mentions:NonNullable<Story["mentions"]>}){
  const [collected,setCollected]=useState(false);
  const [cap,setCap]=useState(6);
  const byKey=new Map(mentions.map(m=>[m.fingerprint,m]));
  const dates=new Map(spread.published.flatMap(s=>s.fingerprints.map(key=>[key,s.time] as const)));
  const entries=spread.observed.flatMap(s=>s.fingerprints.map(key=>({
    key,created:s.time,published:dates.get(key),link:byKey.get(key)?.link??null,
    fallback:byKey.get(key)?.feed_host,copy:false
  })));
  for(const copy of spread.copies.items)entries.push({
    key:copy.fingerprint,created:copy.created,published:copy.published??undefined,
    link:copy.link,fallback:safeUrl(copy.source)?.hostname,copy:true
  });
  if(!entries.length)return <p className="evidence-note">Для карты нужны сетевые публикации.</p>;
  const dated=entries.filter(e=>e.published).length;
  const observed=collected||!dated;
  const steps=new Map<number,typeof entries>();
  for(const entry of entries){
    const time=observed?entry.created:entry.published;
    if(!time)continue;
    const stamp=Date.parse(time);
    if(!Number.isFinite(stamp))continue;
    if(!steps.has(stamp))steps.set(stamp,[]);
    steps.get(stamp)!.push(entry);
  }
  const times=[...steps.keys()].sort((a,b)=>a-b);
  return <section className="spread-map">
    <h3>Карта распространения</h3>
    <div className="profile-tools" role="group" aria-label="Время на карте">
      <button type="button" disabled={!dated} aria-pressed={!observed} onClick={()=>{setCollected(false);setCap(6)}}>По публикации</button>
      <button type="button" aria-pressed={observed} onClick={()=>{setCollected(true);setCap(6)}}>По сбору</button>
    </div>
    <p className="evidence-note">С датой публикации: {dated} из {entries.length}. Учитываются сетевые записи и точные копии.
      {spread.copies.truncated&&" Показана часть копий."} Порядок не доказывает авторство или заимствование.</p>
    <ol aria-label={observed?"Порядок обнаружения":"Порядок публикаций"}>
      {times.slice(0,cap).map((time,i)=><li key={time}>
        {i===0&&<b>{observed?"Первое обнаружение":"Самая ранняя дата в выборке"}</b>}
        <time dateTime={new Date(time).toISOString()}>{new Date(time).toLocaleString("ru-RU",{timeZone:"UTC"})} UTC</time>
        {steps.get(time)!.map((entry,index)=>{
          const url=safeUrl(entry.link);
          return <details key={`${entry.key}-${index}`}>
            <summary>{url?.hostname||entry.fallback||"Без адреса"}{entry.copy?" · точная копия":""}</summary>
            <div>{byKey.get(entry.key)?.excerpt}</div>
            {url&&<a href={url.href} target="_blank" rel="noopener noreferrer">Открыть публикацию</a>}
          </details>;
        })}
      </li>)}
    </ol>
    {times.length>cap&&<button type="button" onClick={()=>setCap(cap+6)}>Ещё на карте</button>}
  </section>;
}

export function Stories({data,select,cap,more}:{
  data:StoryData;select:(anchor:string)=>void;cap:number;more:(value:number)=>void;
}){
  return <div className="evidence-list">
    <p className="evidence-note">Сюжеты сгруппированы по сходству текстов. Дни в сводке указаны по времени сбора.
      {" "}Проверено записей: {data.examined}. Вне сюжетов: {data.ungrouped}.
      {data.truncated&&" Учтены только последние записи."}
    </p>
    {!data.items.length&&<p>Пока нет похожих публикаций, которые можно объединить в сюжет.</p>}
    {data.items.slice(0,cap).map(item=><article key={item.anchor} className="evidence-item">
      <strong>{item.terms.join(", ")||"Сюжет"}</strong>
      <p>{item.excerpt}</p>
      <p>Упоминаний: {item.total} · Негативных: {item.negative}</p>
      <div className="story-share" aria-hidden="true"><div style={{width:`${100*item.negative/Math.max(1,item.total)}%`}}/></div>
      <ol aria-label="Хронология сбора">
        {item.timeline.map(point=><li key={point.day}>
          <time dateTime={point.day}>{point.day} UTC</time> — всего: {point.total}, негативных: {point.negative}
        </li>)}
      </ol>
      {!item.mentions&&<button onClick={()=>select(item.anchor)}>Показать упоминания</button>}
      {item.propagation&&item.mentions&&<SpreadMap spread={item.propagation} mentions={item.mentions}/>}
      {item.mentions?.map(mention=><p key={mention.fingerprint}>
        {source(mention,mention.feed_host)}<br/>{mention.excerpt}
      </p>)}
    </article>)}
    {data.items.length>cap&&<button onClick={()=>more(cap+5)}>Ещё сюжеты</button>}
  </div>;
}
