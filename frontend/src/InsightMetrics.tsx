import {Link} from "react-router-dom";
import {Download} from "lucide-react";
import DailyChart,{type DailyPoint} from "./DailyChart";

const metrics=[
  ["mentions","Упоминания",""],
  ["events","События","&events=true"],
  ["negative","Негатив","&sentiment=negative"],
  ["alerts","Уведомления","&alerts=true"],
] as const;
type Bucket={label:string;value:number};
type Totals=Record<typeof metrics[number][0],number>&{
  points?:DailyPoint[];
  facets?:{categories?:Bucket[];cities?:Bucket[]};
};

export default function InsightMetrics({stats,projectId,analytics}:{
  stats:Totals;projectId:number;analytics:boolean;
}){
  const feed=`/mentions?project=${projectId}`;
  return <>
    <div className="ob-stats">
      {metrics.map(([key,title,filter])=>
        <Link key={key} className="ob-card" to={feed+filter}>
          <span>{title}</span><strong>{stats[key]??"—"}</strong>
        </Link>)}
    </div>
    {analytics&&stats.points&&stats.points.length>0&&
      <DailyChart key={projectId} points={stats.points} projectId={projectId}/>}
    {analytics&&<div className="insight-groups">
      {([["categories","Темы","category"],["cities","Регионы","city"]] as const).map(([key,title,param])=>{
        const buckets=stats.facets?.[key]??[];
        return <section key={key}>
          <h2>{title}{buckets.length>5&&<small> · первые 5 из {buckets.length}</small>}</h2>
          {buckets.slice(0,5).map(({label,value})=>
            <Link key={label} to={`${feed}&${param}=${encodeURIComponent(label)}`}>
              <span>{label}</span><b>{value}</b>
              <span aria-hidden="true" style={{width:`${Math.min(100,100*value/Math.max(stats.mentions,1))}%`}}/>
            </Link>)}
          {!buckets.length&&<p>Нет данных для группировки.</p>}
        </section>;
      })}
    </div>}
  </>;
}

export function ReportShelf({path,plain}:{path:string;plain:boolean}){
  const url=`/api/v1/${path}/report`;
  return <section className="ob-card report-shelf">
    <h2>Сводка по проекту</h2>
    <p>Показатели и примеры публикаций за весь доступный период.</p>
    <div>
      {["PDF","XLSX","DOCX"].map((format,i)=>
        <a key={format} download href={`${url}/${format.toLowerCase()}`}>
          <svg className="format-preview" viewBox="0 0 46 54" fill="none" stroke="currentColor" aria-hidden="true">
            <path d="M5 6H29L40 17V51H5Z" fill="var(--app-active)"/>
            <path d="M29 6V17H40M11 24H34M11 30H34M11 36H34M11 42H26"/>
            {i===1&&<path d="M11 24V42H34V24M19 24V42M27 24V42"/>}
            {i===0&&<path d="M11 17H23" strokeWidth="3"/>}
            {i===2&&<path d="M11 13H24M11 17H19"/>}
          </svg>
          <span>{format}</span>{["Документ","Таблица Excel","Документ Word"][i]}<Download size={18} aria-hidden="true"/>
        </a>)}
    </div>
    <h2>Архив упоминаний</h2>
    <p>{plain?"Текстовая выгрузка публикаций.":"Выгрузка включает настройки проекта и публикации."}</p>
    <a className="report-link" href={url} download>
      Скачать отчёт в формате {plain?"TXT":"JSON"} <Download size={18} aria-hidden="true"/>
    </a>
  </section>;
}
