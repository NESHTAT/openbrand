import {useState,type CSSProperties} from "react";
import {Link} from "react-router-dom";
import {ChevronLeft,ChevronRight} from "lucide-react";

export type DailyPoint={label:string;value:number;negative:number;positive:number};
const series={value:"Все",negative:"Негативные",positive:"Положительные"};
const shortNames={value:"Все",negative:"Негатив",positive:"Позитив"};
const keys=Object.keys(series) as (keyof typeof series)[];
const size=7;
const day=(iso:string)=>iso.split("-").reverse().join(".");

export default function DailyChart({points,projectId}:{points:DailyPoint[];projectId:number}){
  const [metric,select]=useState<keyof typeof series>("value");
  const [offset,setOffset]=useState(0);
  if(!points.length)return null;
  // The API returns ascending UTC dates with posts only. Never interpolate gaps.
  const last=Math.floor((points.length-1)/size)*size;
  const skip=Math.min(offset,last);
  const end=points.length-skip;
  const visible=points.slice(Math.max(0,end-size),end);
  const peak=points.reduce((max,p)=>Math.max(max,p.value),1);
  const range=day(visible[0].label)+(visible.length>1?` — ${day(visible[visible.length-1].label)}`:"");
  return <section className="daily-chart" aria-label="Динамика упоминаний">
    <div className="daily-tools">
      <h2>Дни с публикациями</h2>
      <div role="group" aria-label="Тональность на графике">
        {keys.map(key=><button type="button" key={key} aria-pressed={metric===key}
          aria-label={series[key]} onClick={()=>select(key)}>
          <span>{series[key]}</span><span>{shortNames[key]}</span>
        </button>)}
      </div>
    </div>
    <div className="daily-range">
      {last>0&&<button type="button" aria-label="Предыдущие даты" aria-disabled={skip===last}
        onClick={()=>setOffset(Math.min(last,skip+size))}><ChevronLeft size={18}/></button>}
      <span role="status">{range} · UTC</span>
      {last>0&&<button type="button" aria-label="Следующие даты" aria-disabled={!skip}
        onClick={()=>setOffset(Math.max(0,skip-size))}><ChevronRight size={18}/></button>}
    </div>
    <div className="daily-bars" data-metric={metric}
      style={{"--digits":`${String(peak).length}ch`} as CSSProperties}>
      {visible.map(point=>{
        const params=new URLSearchParams({project:String(projectId),day:point.label});
        if(metric!=="value")params.set("sentiment",metric);
        const count=point[metric];
        return <Link key={point.label} to={`/mentions?${params}`}
          aria-label={`${day(point.label)} UTC · ${series[metric]}: ${count} · Открыть публикации`}>
          <time dateTime={point.label}>{day(point.label)}</time>
          <span aria-hidden="true" style={{"--level":`${100*count/peak}%`} as CSSProperties}/>
          <b>{count}</b>
        </Link>;
      })}
    </div>
  </section>;
}
