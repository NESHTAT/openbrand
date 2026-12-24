import {useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {safeUrl} from "./CompanyEvidence";
import "./voice.css";

type Project={id:number;subject:string};
type Row=Project & {
  version:number;share:number|null;share_change_pp:number|null;
  current:{total:number;negative:number;positive:number;neutral:number;other:number;coverage:string};
  timeline:{day:string;total:number|null;negative:number|null;positive:number|null}[];
};
type Report={
  items:Row[];total:number;warnings:string[];
  overlap:{status:string;unique_texts:number;weighted_shares:Record<string,number|null>;
    pairs:{projects:number[];shared_texts:number}[]};
};
type Findings={version:number;status:string;candidates:{
  name:string;mentions:number;hosts:number;novelty:string;
  examples:{host:string;link:string|null;excerpt:string}[];
}[]};
const warnings:Record<string,string>={
  incomplete_coverage:"Период покрыт не полностью",different_sources:"Источники различаются",
  different_intervals:"Интервалы сбора различаются"
};
const percent=(value:number|null)=>value===null?"—":value.toLocaleString("ru-RU",{style:"percent",maximumFractionDigits:1});

function Shares({report}:{report:Report}){
  const [split,setSplit]=useState(false);
  const {items,overlap}=report;
  const ready=overlap.status==="evaluated";
  const weighted=ready&&split;
  const names=new Map(items.map(p=>[p.id,p.subject]));
  const last=items[0].timeline.at(-1)!;
  return <>
    <h3>Доля упоминаний · Share of Voice</h3>
    <div className="voice-controls" role="group" aria-label="Способ подсчёта">
      <button type="button" aria-pressed={!weighted} onClick={()=>setSplit(false)}>По упоминаниям</button>
      <button type="button" disabled={!ready} aria-pressed={weighted} onClick={()=>setSplit(true)}>По текстам</button>
    </div>
    <p>{items[0].timeline[0].day} — {last.day} · Упоминаний: {report.total}
      {ready?` · Уникальных текстов: ${overlap.unique_texts}`:" · Архив изменился, повторите сравнение."}</p>
    <p>{weighted?"Вес каждого точного текста делится поровну между проектами, где он найден.":
      "Текст учитывается один раз в каждом проекте, куда он попал. Изменение доли — к предыдущему равному периоду."}</p>
    {report.warnings.length>0&&<p><strong>{report.warnings.map(w=>warnings[w]).join(". ")}.</strong></p>}
    {items[0].share===null&&<p>Для расчёта нужны плановые сборы во всех проектах и хотя бы одно сетевое упоминание.</p>}
    {items.map(({id,subject,current:c,share,share_change_pp:delta,timeline})=>{
      const value=weighted?overlap.weighted_shares[id]:share;
      return <div key={id} className="voice-row">
        <div className="voice-heading"><strong>{subject}</strong><b>{percent(value)}</b></div>
        {value!==null&&<div className="voice-track" aria-hidden="true"><div style={{width:`${value*100}%`}}/></div>}
        <p>Упоминаний: {c.total} · Негативных: {c.negative} ({percent(c.total?c.negative/c.total:null)}) · Позитивных: {c.positive} · Нейтральных: {c.neutral}
          {c.other>0&&` · Прочих: ${c.other}`}{c.coverage!=="complete"&&(c.coverage==="no_runs"?" · Нет плановых сборов":" · Неполный период")}
          {!weighted&&delta!==null&&` · Изменение доли: ${delta.toLocaleString("ru-RU",{signDisplay:"exceptZero",maximumFractionDigits:2})} п. п.`}</p>
        <details><summary>Динамика по дням · {subject}</summary>
          <p>Всего / негативных / позитивных. Прочерк — нет наблюдений.</p>
          {timeline.map(t=><div className="voice-heading" key={t.day}><time>{t.day}</time>
            <span>{t.total===null?"—":`${t.total} / ${t.negative} / ${t.positive}`}</span></div>)}
        </details>
      </div>;
    })}
    {ready&&<details><summary>Общие тексты по парам проектов</summary>
      {overlap.pairs.map(pair=><p key={pair.projects.join("-")}>{pair.projects.map(id=>names.get(id)).join(" и ")}: {pair.shared_texts}</p>)}
    </details>}
  </>;
}

export default function VoiceDesk({project,version,others,api,draft,add}:{
  project:number;version:number;others:Project[];api:(path:string)=>Promise<any>;
  draft:string[];add?:(name:string)=>void;
}){
  const [days,period]=useState(7);
  const [selected,choose]=useState<number[]>([]);
  const ids=[project,...selected.filter(id=>others.some(p=>p.id===id))];
  const options={retry:false,staleTime:60000,refetchOnWindowFocus:false};
  const comparison=useQuery<Report>({
    ...options,queryKey:["voice",ids,version,days],enabled:ids.length>1,
    queryFn:async()=>{
      const report:Report=await api(`openbrand/comparison?ids=${ids.join("&ids=")}&days=${days}&overlap=true`);
      if(report.items[0].version!==version)throw Error("Версия изменилась. Откройте проект заново.");
      return report;
    }
  });
  const findings=useQuery<Findings>({
    ...options,queryKey:["discoveries",project,version,days],
    queryFn:async()=>{
      const data:Findings=await api(`openbrand/projects/${project}/discoveries?days=${days}`);
      if(data.version!==version)throw Error("Версия изменилась. Откройте проект заново.");
      return data;
    }
  });
  const data=findings.data;
  return <section className="ob-card voice-desk">
    <div className="voice-heading"><h2>Сравнение проектов</h2>
      <div className="voice-controls" role="group" aria-label="Завершённые дни">
        {[1,7,30].map(n=><button type="button" key={n} aria-pressed={days===n} onClick={()=>period(n)}>{n} дн.</button>)}
      </div>
    </div>
    <p>Сетевые упоминания текущих версий за полные дни по времени сбора (UTC). Доли отражают выборку, а не рынок.</p>
    {others.length?<><p>Выберите до четырёх проектов для сравнения с текущим.</p>
      <div className="voice-controls" role="group" aria-label="Другие проекты">
        {others.map(p=>{
          const active=ids.includes(p.id);
          return <button type="button" key={p.id} aria-pressed={active} disabled={!active&&ids.length>=5}
            onClick={()=>choose(active?ids.slice(1).filter(id=>id!==p.id):[...ids.slice(1),p.id])}>{p.subject} · №{p.id}</button>;
        })}
      </div></>:<p>Для сравнения создайте отдельный проект для второго бренда.</p>}
    {ids.length>1&&(comparison.isError?<p role="alert">{comparison.error.message} <button type="button" onClick={()=>comparison.refetch()}>Повторить сравнение</button></p>:
      comparison.data?<Shares report={comparison.data}/>:<p role="status">Сравниваем проекты…</p>)}
    <h3>Возможные конкуренты</h3>
    <p>С кем сравнивали текущий объект хотя бы на двух сайтах. Проверьте контекст перед добавлением.</p>
    {findings.isError?<p role="alert">{findings.error.message} <button type="button" onClick={()=>findings.refetch()}>Повторить поиск</button></p>:
      !data?<p role="status">Ищем сравнения…</p>:data.status==="archive_changed"?<p>Архив изменился. Обновите страницу.</p>:<>
        {data.status==="partial"&&<p>Выборка неполная. Новизну сравнения определить нельзя.</p>}
        {!data.candidates.length&&<p>В выборке нет подходящих сравнений.</p>}
        {data.candidates.map(c=>{
          const added=draft.some(s=>s.trim().toLowerCase()===c.name.toLowerCase());
          return <details key={c.name}>
            <summary>{c.name} · сайтов: {c.hosts} · упоминаний: {c.mentions}{c.novelty==="new_in_window"&&" · В прошлом периоде не встречался"}</summary>
            {c.examples.map(e=>{
              const url=safeUrl(e.link);
              return <p key={e.host}>{e.excerpt} · {url?<a href={url.href} target="_blank" rel="noopener noreferrer">{e.host}</a>:e.host}</p>;
            })}
            {add&&<button type="button" disabled={added||draft.length>=60} onClick={()=>add(c.name)}>{added?"В списке":"Добавить в черновик"}</button>}
          </details>;
        })}
      </>}
  </section>;
}
