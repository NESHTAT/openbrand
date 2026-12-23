import {useState,type ReactNode} from "react";
import {useQuery} from "@tanstack/react-query";
import {Connections,Stories} from "./CompanyEvidence";
import "./company-profile.css";

type Row=Record<string,any>;
const sections={passport:"Паспорт",connections:"Связи",stories:"Хронология"} as const;
type Section=keyof typeof sections;
const checks:Record<string,string>={
  match:"Официальное название в Wikidata совпадает с записью GLEIF.",
  different:"Названия в Wikidata и GLEIF различаются.",
  no_entity:"Нет идентификатора Wikidata.",no_lei:"Идентификатор LEI не найден.",
  ambiguous_lei:"Найдено несколько LEI.",invalid_lei:"Некорректный LEI.",
  no_official_name:"Нет официального названия для сравнения.",
};
const stamp=(v:string)=>new Date(v).toLocaleString("ru",{dateStyle:"medium",timeStyle:"short"});

function Passport({data,summary}:{data:Row;summary:(config:Row)=>ReactNode}){
  const {monitoring:m,identity_check:check}=data;
  const evidence=check?.evidence;
  return <>
    {summary({...data.profile,...data.strategy})}
    <div className="profile-grid">
      <section>
        <h3>Сверка названия</h3>
        <p>{check?checks[evidence?.status]??"Недостаточно данных для сверки.":"Для этой версии проекта нет сохранённой проверки."}</p>
        {evidence?.registry_name&&<p>GLEIF: {evidence.registry_name}</p>}
        {check&&<p>Проверено: {stamp(check.checked)}</p>}
      </section>
      <section>
        <h3>{m.active?"Мониторинг включён":"Мониторинг на паузе"}</h3>
        <p>Источников: {m.sources.length} · Сбор разрешён: {m.sources.filter((s:Row)=>s.approved).length}</p>
        <p>{m.last_run?`Последний сбор: ${stamp(m.last_run.created)}`:"Нет сведений о последнем сборе."}</p>
        {m.due&&<p>Следующий запуск: {stamp(m.due)}</p>}
        {m.failures>0&&<p>Сбоев подряд: {m.failures}</p>}
      </section>
    </div>
  </>;
}

export default function CompanyProfile({project,api,summary}:{
  project:Row;api:(path:string)=>Promise<any>;summary:(config:Row)=>ReactNode;
}){
  const [open,setOpen]=useState(false);
  const [section,setSection]=useState<Section>("passport");
  const [days,setDays]=useState(7);
  const [anchor,setAnchor]=useState("");
  const [storyCap,setStoryCap]=useState(5);
  const suffix=section==="connections"?`?days=${days}`:section==="stories"&&anchor?`?anchor=${encodeURIComponent(anchor)}`:"";
  const result=useQuery({
    queryKey:["company-profile",project.id,project.version,section,suffix],
    enabled:open,staleTime:30000,gcTime:60000,retry:false,refetchOnWindowFocus:false,
    queryFn:async()=>{
      const data=await api(`openbrand/projects/${project.id}/${section}${suffix}`);
      if(data.version!==project.version || (section==="passport"&&data.project!==project.id))
        throw Error("Версия проекта изменилась. Откройте проект заново.");
      return data;
    },
  });
  const {config}=project;
  return <details className="project-profile" onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>
      <strong>{config.subject}</strong>
      <span>Паспорт · Карта связей · Хронология</span>
    </summary>
    {open&&<>
      <div className="profile-tools">
        <div role="group" aria-label="Раздел паспорта">
          {(Object.keys(sections) as Section[]).map(key=>
            <button key={key} aria-pressed={section===key} onClick={()=>{setAnchor("");setSection(key)}}>{sections[key]}</button>)}
        </div>
        {section==="connections"&&<select aria-label="Период связей" value={days} onChange={e=>setDays(Number(e.target.value))}>
          <option value="1">За сутки</option><option value="7">За 7 дней</option><option value="30">За 30 дней</option>
        </select>}
        {anchor&&<button onClick={()=>setAnchor("")}>← Все сюжеты</button>}
        <button disabled={result.isFetching} onClick={()=>result.refetch()}>Обновить раздел</button>
      </div>
      <p className="evidence-note">Версия {project.version} · Фильтры обзора ниже не применяются к этому разделу.</p>
      {result.isFetching||result.isPending?<p role="status">Загружаем данные…</p>:
        result.isError?<p role="alert">{result.error.message} <button onClick={()=>result.refetch()}>Повторить</button></p>:
        section==="passport"?<Passport data={result.data} summary={summary}/>:
        section==="connections"?<Connections key={`${days}:${result.dataUpdatedAt}`} data={result.data}/>:<Stories data={result.data} select={setAnchor} cap={storyCap} more={setStoryCap}/>}
    </>}
  </details>;
}
