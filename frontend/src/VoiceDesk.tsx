import {useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {safeUrl} from "./CompanyEvidence";
import "./voice.css";

type Project={id:number;subject:string};
type Row=Project & {
  version:number;share:number|null;share_change_pp:number|null;
  reputation:{current:number|null;change_points:number|null;current_reasons:string[]};
  current:{total:number;negative:number;positive:number;neutral:number;other:number;coverage:string};
  timeline:{day:string;total:number|null;negative:number|null;positive:number|null}[];
};
type Pair={
  projects:number[];shared_texts:number;only_left:number;only_right:number;
  matched_feeds:{status:string;urls:string[];items:{project:number;total:number;negative:number;negative_share:number|null}[]};
  sample:{truncated:boolean;sizes:number[];right_hosts_only:string[];left_hosts_only:string[];
    stories:{count:number;items:{terms:string[];sides:{project:number;total:number;negative:number;
      example:{link:string|null;excerpt:string}}[]}[]}};
};
type Report={
  items:Row[];total:number;warnings:string[];
  overlap:{status:string;unique_texts:number;weighted_shares:Record<string,number|null>;
    pairs:Pair[]};
};
type Evidence={host:string;link:string|null;excerpt:string};
type Finding={mentions:number;hosts:number;novelty:string;examples:Evidence[]};
type Named=Finding & {name:string};
type Findings={version:number;status:string;candidates:Named[];radar:{themes:Named[];organizations:Named[]};
  stories:(Finding & {terms:string[];negative:number})[]};
const warnings:Record<string,string>={
  incomplete_coverage:"Период покрыт не полностью",different_sources:"Источники различаются",
  different_intervals:"Интервалы сбора различаются"
};
const percent=(value:number|null)=>value===null?"—":value.toLocaleString("ru-RU",{style:"percent",maximumFractionDigits:1});

function Examples({items}:{items:Evidence[]}){
  return <>{items.map(e=>{
    const url=safeUrl(e.link);
    return <p key={e.host}>{e.excerpt} · {url?<a href={url.href} target="_blank" rel="noopener noreferrer">{e.host}</a>:e.host}</p>;
  })}</>;
}

function Agenda({data}:{data:Findings}){
  const entries=[
    ...data.stories.map(s=>({...s,title:`Сюжет · ${s.terms.join(", ")} · негативных: ${s.negative}`})),
    ...data.radar.themes.map(t=>({...t,title:`Тема · ${t.name}`})),
    ...data.radar.organizations.map(t=>({...t,title:`Организация · ${t.name}`}))
  ];
  return <>
    <h3>Повестка текущего проекта</h3>
    <p>Проверяем до 500 публикаций за каждый период. Новизна — отсутствие совпадений в предыдущем равном периоде. Упоминание организации не подтверждает связь.</p>
    {!entries.length&&<p>Пока нет повторяющихся сюжетов, тем или организаций.</p>}
    {entries.map((e,i)=><details key={i}>
      <summary>{e.title}{e.novelty==="new_in_window"&&" · Впервые за два периода"}</summary>
      <p>Упоминаний: {e.mentions} · Сайтов: {e.hosts}</p>
      <Examples items={e.examples}/>
    </details>)}
  </>;
}

function Brief({report}:{report:Report}){
  const {items,overlap}=report;
  const names=new Map(items.map(p=>[p.id,`${p.subject} №${p.id}`]));
  const dates=items[0].timeline;
  const period=dates.length===1?`${dates[0].day} UTC`:`${dates[0].day} — ${dates.at(-1)!.day} UTC`;
  const lines=items.map(({id,current:c,reputation:r})=>{
    const change=r.change_points===null?"":` (изменение: ${r.change_points.toLocaleString("ru",{signDisplay:"exceptZero"})} п.)`;
    const index=r.current===null?r.current_reasons.map(reason=>reason==="small_sample"?"меньше 10 классифицированных текстов":"неполный период").join(", "):r.current.toLocaleString("ru")+change;
    return `${names.get(id)} · Негативных: ${c.negative} из ${c.total} (${percent(c.total?c.negative/c.total:null)}). Индекс: ${index}.`;
  });
  const pairs=overlap.status==="evaluated"?overlap.pairs:[];
  const title=(p:Pair)=>p.projects.map(id=>names.get(id)).join(" и ");
  const summary=(p:Pair)=>`${title(p)} · Общих текстов: ${p.shared_texts} · Похожих сюжетов в выборке: ${p.sample.stories.count}`;
  const note="Индекс = 100 × (позитивные − негативные) / (позитивные + нейтральные + негативные). Изменение — к предыдущему равному периоду. Индекс описывает выборку, не компанию.";
  const caveats=report.warnings.map(w=>warnings[w]).join(". ");
  const priority=pairs.flatMap(pair=>pair.sample.stories.items.map(story=>({pair,story,
    negative:story.sides.reduce((n,s)=>n+s.negative,0)}))).sort((a,b)=>b.negative-a.negative)[0];
  const focus=priority?.negative?`Проверить сюжет: ${priority.story.terms.join(", ")}. ${priority.story.sides.map(s=>
    `${names.get(s.project)}: негативных ${s.negative} из ${s.total}`).join("; ")}.`:"";
  const text=["OpenBrand · Сводка для руководителя",period,"Сетевые публикации текущих версий по времени сбора.",caveats,
    ...lines,focus,note,...pairs.map(summary),pairs.length?"Сюжеты: до 250 последних текстов каждого проекта, без точных совпадений.":"Архив изменился. Повторите сравнение."].filter(Boolean).join("\n\n");
  return <section className="voice-brief">
    <div className="voice-heading"><h3>Сводка для руководителя</h3>
      <a download={`OpenBrand-${dates[0].day}.txt`} href={`data:text/plain;charset=utf-8,${encodeURIComponent(text)}`}>Скачать TXT</a>
    </div>
    <p>{period}{caveats&&` · ${caveats}`}</p>
    <div className="voice-columns">{lines.map((line,i)=><div className="voice-row" key={items[i].id}>{line}</div>)}</div>
    {focus&&<p className="voice-focus">{focus}</p>}
    <p>{note}</p>
    {!!pairs.length&&<>
      <h3>Пересечения повестки</h3>
      <p>Одинаковые тексты считаются отдельно. Для похожих сюжетов проверяем до 250 последних текстов каждого проекта. Показаны до пяти сюжетов на пару. Совпадение не доказывает связь компаний.</p>
      {pairs.map(pair=>{
        const {sample,matched_feeds:feeds,projects:[a,b]}=pair;
        return <details key={pair.projects.join("-")}>
          <summary>{summary(pair)}</summary>
          <p>Уникальные для пары тексты: {names.get(a)} — {pair.only_left}, {names.get(b)} — {pair.only_right}.</p>
          <div className="voice-columns"><section>
          <strong>Негатив на общих источниках</strong>
          {feeds.status==="no_common_feeds"?<p>Нет общих фиксированных лент. Поисковые шаблоны не учитываются.</p>:<>
            <p>Общих лент: {feeds.urls.length}. {feeds.status!=="evaluated"&&"Период неполный, доли не рассчитаны."}</p>
            {feeds.items.map(f=><p key={f.project}>{names.get(f.project)}: {f.negative} из {f.total} ({percent(f.negative_share)})</p>)}
          </>}
          </section><section><strong>Что проверить</strong>
          <p>В выборке: {sample.sizes.join(" и ")}. {sample.truncated&&"Показана часть архива."}</p>
          {[sample.left_hosts_only,sample.right_hosts_only].map((hosts,i)=>hosts.length>0&&<p key={i}>
            Сайты только у {names.get(pair.projects[i])}: {hosts.join(", ")}. Проверьте, подходят ли они второму проекту.</p>)}
          </section></div>
          {sample.stories.items.map((s,i)=><section className="voice-row" key={i}>
            <strong>{s.terms.join(" · ")}</strong>
            <div className="voice-columns">{s.sides.map(side=>{
              const url=safeUrl(side.example.link);
              return <p key={side.project}>{names.get(side.project)} · Негативных: {side.negative} из {side.total}<br/>
                {side.example.excerpt} {url&&<a href={url.href} target="_blank" rel="noopener noreferrer">{url.hostname}</a>}</p>;
            })}</div>
          </section>)}
        </details>;
      })}
    </>}
  </section>;
}

function Shares({report}:{report:Report}){
  const [split,setSplit]=useState(false);
  const {items,overlap}=report;
  const ready=overlap.status==="evaluated";
  const weighted=ready&&split;
  const last=items[0].timeline.at(-1)!;
  return <>
    <Brief report={report}/>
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
  </>;
}

export default function VoiceDesk({project,version,others,api,draft,add}:{
  project:number;version:number;others:Project[];api:(path:string)=>Promise<any>;
  draft:string[];add?:(name:string)=>void;
}){
  const [days,period]=useState(7);
  const [selected,choose]=useState<number[]>([]);
  const ids=[project,...selected.filter(id=>others.some(p=>p.id===id))];
  const options={retry:false,gcTime:0,refetchOnWindowFocus:false};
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
            <Examples items={c.examples}/>
            {add&&<button type="button" disabled={added||draft.length>=60} onClick={()=>add(c.name)}>{added?"В списке":"Добавить в черновик"}</button>}
          </details>;
        })}
        <Agenda data={data}/>
      </>}
  </section>;
}
