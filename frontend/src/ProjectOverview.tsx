import type {ReactNode} from "react";
import {useSearchParams} from "react-router-dom";
import {useQuery} from "@tanstack/react-query";
import {Overview,overviewParams} from "./Overview";
import "./overview-filters.css";

type Bucket={label:string;value:number};
type Point=Bucket&{negative:number;positive:number};
const labels:Record<string,string>={NEGATIVE:"Негативная",POSITIVE:"Положительная",NEUTRAL:"Нейтральная",MIXED:"Смешанная"};
const names={category:"Тема",city:"Регион",sentiment:"Тональность",day:"День UTC"};

export function ProjectOverview({project,chart,api}:{
  api:(path:string)=>Promise<Record<string,any>>;
  project:Record<string,any>;
  chart:(points:Point[],click:(day:string)=>void)=>ReactNode;
}){
  const [search,setSearch]=useSearchParams();
  const filters=overviewParams(search);
  const query=filters.toString();
  const result=useQuery({
    queryKey:["overview",project.id,project.version,query],
    enabled:!!query, gcTime:0, retry:false, refetchOnWindowFocus:false,
    queryFn:()=>api(`openbrand/projects/${project.id}/overview?${query}`),
  });
  function change(key:string,value:string){
    const next=new URLSearchParams(filters);
    next.set("project",String(project.id));
    if(value)next.set(key,value);else next.delete(key);
    setSearch(next);
  }
  const {facets:all,points:days}=project.totals;
  const choices:Record<string,Bucket[]>={
    category:all.categories??[], city:all.cities??[], sentiment:all.sentiments??[], day:days,
  };
  const controls=<div className="overview-filters" role="group" aria-label="Фильтры обзора">
    {Object.entries(names).map(([key,title])=>{
      const current=filters.get(key)??"";
      const value=key==="sentiment"?current.toUpperCase():current;
      const options=choices[key].filter(b=>b.label);
      return <label key={key}>{title}
        <select value={value} onChange={e=>change(key,e.target.value)}>
          <option value="">Все</option>
          {value&&!options.some(b=>b.label===value)&&<option value={value}>{value}</option>}
          {options.map(b=><option key={b.label} value={b.label}>
            {key==="sentiment"?labels[b.label]??b.label:b.label}
          </option>)}
        </select>
      </label>;
    })}
    <button disabled={!query} onClick={()=>setSearch({project:String(project.id)})}>Сбросить все</button>
  </div>;
  if(query&&(result.isFetching||result.isPending))return <>{controls}<p role="status">Обновляем обзор…</p></>;
  if(query&&result.isError)return <>{controls}<p role="alert">{result.error.message} <button onClick={()=>result.refetch()}>Повторить</button></p></>;
  const {mentions,fresh,negative,events,alerts,runs,facets,points}=query?result.data!:project.totals;
  const snapshot={
    total:mentions, fresh, negative, incidents:events, alerts, runs,points,
    cities:facets.cities??[], categories:facets.categories??[], sentiments:facets.sentiments??[],
  };
  return <>
    {controls}
    {!!query&&<p role="status">{mentions?`Публикаций в выборке: ${mentions}`:"По этим условиям публикаций нет."}</p>}
    <Overview data={snapshot} labels={labels} filters={filters} chart={chart(points,day=>change("day",day))}/>
  </>;
}
