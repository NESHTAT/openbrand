import {useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {safeUrl} from "./CompanyEvidence";

type Sample={fingerprint:string;excerpt:string;link:string|null;created?:string;collected?:string;
  imported?:boolean;tone?:string};
type Finding={examples:Sample[]};
type Report={
  version:number;start:string;end:string;current:{total:number;negative:number;coverage:string};
  change:{total:number;negative:number}|null;
  issues:(Finding & {label:string;current:{negative:number};recurring:boolean})[];
  stories:(Finding & {terms:string[];mentions:number;hosts:number;novelty:string})[];
  story_status:string;issue_status:string;
  screening:{created:string;assessment:{status:string;items:(Finding & {
    level:string;previous:{negative:number};recent:{negative:number};actions:string[]
  })[]}}|null;
};
const tones:Record<string,string>={positive:"Позитив",negative:"Негатив",neutral:"Нейтральные",mixed:"Смешанные"};
const date=(value:string)=>new Date(value).toLocaleString("ru-RU",{timeZone:"UTC",dateStyle:"short",timeStyle:"short"});
const delta=(n:number)=>n.toLocaleString("ru-RU",{signDisplay:"exceptZero"});

function Samples({items}:{items:Sample[]}){
  return <>{items.map(entry=>{
    const url=safeUrl(entry.link);
    const time=entry.created||entry.collected;
    return <blockquote key={entry.fingerprint}>
      {entry.excerpt}
      <footer>{entry.tone&&`${tones[entry.tone]??"Без оценки"} · `}
        {entry.imported&&"Импорт · "}
        {time&&`Собрано ${date(time)} UTC`}
        {url&&<> · <a target="_blank" rel="noopener noreferrer" href={url.href}>{url.hostname}</a></>}
      </footer>
    </blockquote>;
  })}</>;
}

export type Reply={answer:string;examples?:Sample[];statistics?:{sentiment:string;count:number}[]};
export function Answer({reply}:{reply:Reply}){
  return <>
    <p>{reply.answer}</p>
    {reply.statistics&&<p>Данные для ответа: {reply.statistics.map(s=>
      `${tones[s.sentiment]??"Без оценки"} — ${s.count}`).join(" · ")}. ИИ видел только вопрос и статистику.</p>}
    {!!reply.examples?.length&&<details><summary>Примеры из архива · {reply.examples.length}</summary>
      <Samples items={reply.examples}/>
    </details>}
  </>;
}

function Review({data}:{data:Report}){
  const {screening,current,change}=data;
  const warnings=screening?.assessment.items??[];
  const lastDay=new Date(Date.parse(data.end)-1).toISOString().slice(0,10);
  const firstDay=new Date(data.start).toISOString().slice(0,10);
  const unavailable=screening?.assessment.status==="sample_limit"?"Слишком много публикаций для проверки ускорения.":
    screening?.assessment.status==="incomplete_archive"?"В архиве не хватает публикаций для проверки.":
    "Для оценки нужны четыре сопоставимых сбора за 24 часа.";
  const risk=<section className="brief-risk">
    <h3>Последняя проверка рисков</h3>
    {screening&&<p>{date(screening.created)} UTC · Независимо от выбранного периода</p>}
    {!warnings.length&&<p>{screening?.assessment.status==="evaluated"?
      "Ускорения негативных сюжетов не выявлено.":unavailable}</p>}
    {warnings.map((warning,i)=><details key={i} open={i===0}>
      <summary>{warning.level==="escalate"?"Передать на проверку":"Обратить внимание"} · Негативных: {warning.recent.negative}</summary>
      <p>В двух последних сборах негативных публикаций: {warning.recent.negative}, в двух предыдущих: {warning.previous.negative}. Это сигнал, а не подтверждение кризиса.</p>
      <ul>{warning.actions.map(action=><li key={action}>{action}</li>)}</ul>
      <Samples items={warning.examples}/>
    </details>)}
  </section>;
  return <>
    <p>{firstDay}{firstDay!==lastDay&&` — ${lastDay}`} · По времени сбора, UTC · Без импорта</p>
    {!!warnings.length&&risk}
    {current.coverage==="no_runs"&&!current.total?<p>За период нет плановых сборов. Для сводки запустите мониторинг сетевого источника.</p>:<>
      <p><strong>Упоминаний: {current.total} · Негативных: {current.negative}</strong><br/>
        {change?`К предыдущему периоду: упоминания ${delta(change.total)}, негативные ${delta(change.negative)}.`:
          "Наблюдение неполное. Сравнить периоды нельзя."}</p>
      <div className="brief-topics"><section><h3>Темы жалоб</h3>
      {data.issues.length?<p>Темы чаще встречаются в негативных текстах. Причину проверьте по примерам.</p>:
        <p>{data.issue_status==="insufficient_data"?"Для оценки нужно от 8 публикаций, из них от 3 негативных.":
          data.issue_status==="sample_limit"?"Слишком много публикаций для анализа тем. Выберите более короткий период.":
          "Тем с повышенной долей негатива не найдено."}</p>}
      {data.issues.map((topic,i)=><details key={i}>
        <summary>{topic.label} · Негативных: {topic.current.negative}{topic.recurring&&" · Повторяется"}</summary>
        <Samples items={topic.examples}/>
      </details>)}
      </section><section><h3>Сюжеты</h3>
      {data.story_status!=="evaluated"&&<p>Выборка неполная. Новизну подтвердить нельзя.</p>}
      {!data.stories.length&&<p>Нет похожих текстов с разных сайтов или из разных сборов.</p>}
      {data.stories.map((story,i)=><details key={i}>
        <summary>{story.novelty==="new_in_window"&&"Новый за период · "}{story.terms.slice(0,4).join(" · ")||"Похожие публикации"} — {story.mentions}</summary>
        <p>Сайтов: {story.hosts}. {story.novelty==="new_in_window"?"В прошлом периоде похожих текстов не было.":
          story.novelty==="seen_before"?"Сюжет встречался и раньше.":"Мало данных для сравнения."}</p>
        <Samples items={story.examples}/>
      </details>)}
      </section></div>
    </>}
    {!warnings.length&&risk}
  </>;
}

export default function Briefing({path,version,api}:{path:string;version:number;api:(path:string)=>Promise<Report>}){
  const [days,setDays]=useState(1);
  const query=useQuery({queryKey:["briefing",path,version,days],retry:false,gcTime:0,refetchOnWindowFocus:false,
    queryFn:()=>api(`${path}/briefing?days=${days}`)});
  return <section className="ob-card risk-desk briefing" aria-label="Сводка за период">
    <div className="risk-title"><h2>Что изменилось</h2>
      <button disabled={query.isFetching} onClick={()=>void query.refetch()}>Обновить сводку</button>
    </div>
    <div className="risk-runs" role="group" aria-label="Завершённые сутки">
      {[1,7].map(n=><button key={n} aria-pressed={days===n} onClick={()=>setDays(n)}>{n===1?"Вчера":"7 дней"}</button>)}
    </div>
    <div aria-live="polite" aria-busy={query.isFetching}>
      {query.isError?<p role="alert">Не удалось получить сводку. Повторите запрос.</p>:
        !query.data?<p>Готовим сводку…</p>:query.data.version!==version?<p>Версия изменилась. Обновите проект.</p>:
          <Review key={days} data={query.data}/>}
    </div>
  </section>;
}
