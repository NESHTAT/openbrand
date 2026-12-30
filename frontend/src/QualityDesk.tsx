import {useState} from "react";
import {useMutation,useQuery,useQueryClient} from "@tanstack/react-query";
import {Link,useSearchParams} from "react-router-dom";
import {safeUrl} from "./CompanyEvidence";
import "./quality.css";

type Api=(path:string,body?:unknown)=>Promise<any>;
type Label="relevant"|"irrelevant";
export type Feedback={label:Label|null;revision:number};
export const choices={relevant:"По теме",irrelevant:"Не по теме",unreviewed:"Без оценки"};
type Example={fingerprint:string;link:string|null;excerpt:string;label?:Label|null};
type Suggestion={term:string;irrelevant:number;unreviewed:number;evidence:Example[];review:Example[]};
type Learning={version:number;status:string;relevant:number;irrelevant:number;pending_truncated:boolean;
  pending_examined:number;suggestions:Suggestion[]};
type Query={query:string;index:number;attempts:number;complete:number;errors:number;accepted:number;reviewed:number;
  relevant:number;unreviewed:number;relevant_share:number|null;text_matches:number|null;action:string;examples:Example[]};
type Performance={version:number;runs:number;truncated:boolean;retention_limited:boolean;search_slots:number[];items:Query[]};
type Advice={version:number;runs:number;items:{message:string;code:string;run_ids:number[];
  metrics:{url?:string;failures?:number;current?:number;suggested?:number;processed?:number;rejected?:number}}[]};
const actions:Record<string,string>={keep:"Сохранить запрос",refine:"Уточнить формулировку",mixed:"Смешанные результаты",
  not_tested:"Поиск не запускался",incomplete:"Нет полных ответов",missing_origin:"Не все публикации доступны",
  review_query:"Проверить запрос",collect_more:"Нужно больше сборов",review_examples:"Оцените публикации"};
const normalize=(value:string)=>value.normalize("NFKC").trim().toLowerCase().replaceAll("ё","е");

export function Rating({api,project,version,fingerprint,feedback,owner,onSaved}:{
  api:Api;project:number;version:number;fingerprint:string;feedback:Feedback|null;owner:boolean;onSaved:(message:string)=>void
}){
  const cache=useQueryClient();
  const path=`openbrand/projects/${project}`;
  const save=useMutation<Feedback,Error,Label|null>({
    mutationFn:label=>api(`${path}/relevance`,{version,fingerprint,label,revision:feedback?.revision??0}),
    onSuccess:async result=>{
      onSaved(result.label?`Оценка сохранена: ${choices[result.label]}`:"Оценка снята");
      await Promise.all([["feed",path],["quality",project],["discoveries",project],["company-profile",project],
        ["briefing",path]].map(queryKey=>cache.invalidateQueries({queryKey})));
    }
  });
  if(!owner)return feedback?.label?<small>Оценка владельца: {choices[feedback.label]}</small>:null;
  return <div className="rating" role="group" aria-label="Оценка публикации">
    {(["relevant","irrelevant"] as const).map(label=>
      <button key={label} type="button" aria-pressed={feedback?.label===label} disabled={save.isPending}
        onClick={()=>save.mutate(feedback?.label===label?null:label)}>{choices[label]}</button>)}
    {feedback?.label&&<span>Нажмите ещё раз, чтобы снять оценку.</span>}
    {save.isError&&<p role="alert">{save.error.message}</p>}
  </div>;
}

function Examples({items}:{items:Example[]}){
  return <>{items.map(e=>{
    const url=safeUrl(e.link);
    return <blockquote key={e.fingerprint}>{e.label&&<strong>{choices[e.label]} · </strong>}{e.excerpt}
      {url&&<> · <a target="_blank" rel="noopener noreferrer" href={url.href}>{url.hostname}</a></>}
    </blockquote>;
  })}</>;
}

function Suggestions({data,feed,draft,add}:{data:Learning;feed:string;draft:string[];add?:(term:string)=>void}){
  const full=draft.filter(s=>s.trim()).length>=60;
  return <>
    <h3>Подсказки для исключений</h3>
    <p>{data.status==="review_limit"&&"Последние 500 оценок. "}По теме: {data.relevant} · Не по теме: {data.irrelevant}</p>
    <Link to={`${feed}&relevance=unreviewed`}>Открыть публикации без оценки</Link>
    {data.status==="review_limit"?<p>Оценено больше 500 публикаций. Подбор остановлен, чтобы не пропустить полезные тексты.</p>:
      data.status==="insufficient_labels"?<p>Отметьте хотя бы две сетевые публикации по теме и две не по теме. Импорт и старые версии не участвуют.</p>:
      <>
        <p>Ищем повторяющиеся слова из ненужных текстов, которых нет в полезных публикациях и условиях стратегии.
          {data.pending_truncated&&` Среди неоценённых проверены только последние ${data.pending_examined}.`}</p>
        {!data.suggestions.length&&<p>Подходящих слов для исключения пока нет.</p>}
        {data.suggestions.map(s=>{
          const exists=draft.some(word=>normalize(word)===normalize(s.term));
          return <details key={s.term}>
            <summary>{s.term} · Не по теме: {s.irrelevant} · Без оценки: {s.unreviewed}</summary>
            <Examples items={s.evidence}/>
            {s.review.length>0&&<><strong>Проверьте перед исключением</strong><Examples items={s.review}/></>}
            {add&&<button type="button" disabled={exists||full} onClick={()=>add(s.term)}>
              {exists?"В исключениях":full?"Лимит: 60 исключений":`Добавить «${s.term}» в черновик`}
            </button>}
          </details>;
        })}
      </>}
  </>;
}

function Results({report,feed}:{report:Performance;feed:string}){
  return <>
    <p>Сетевых сборов: {report.runs}.{report.truncated&&" Учтены только последние 120 сборов."}
      {report.retention_limited&&" Часть периода выходит за срок хранения."}</p>
    {!report.search_slots.length?<p>Нет поисковых источников. Совпадение слов в тексте не означает, что запрос нашёл публикацию.</p>:
      <p>Доля полезных публикаций считается только по оценённым. Учитывается запрос, который нашёл текст первым.</p>}
    {!report.items.length&&<p>В сохранённой стратегии нет поисковых фраз.</p>}
    {report.items.map(q=><details key={q.index}>
      <summary>№{q.index+1} · {q.query} · {actions[q.action]}{q.relevant_share!==null&&` · По теме: ${Math.round(q.relevant_share*100)}%`}</summary>
      <p>Полных ответов: {q.complete} из {q.attempts} · Ошибок: {q.errors} · Принято: {q.accepted}
        {q.text_matches!==null&&` · Совпадений в текстах: ${q.text_matches}`}</p>
      <p>По теме: {q.relevant} из {q.reviewed} оценённых · Без оценки: {q.unreviewed}</p>
      <Examples items={q.examples}/>
      {q.unreviewed>0&&<Link to={`${feed}&relevance=unreviewed&query_index=${q.index}`}>Проверить без оценки за всю версию</Link>}
    </details>)}
  </>;
}

export default function QualityDesk({api,project,version,draft,add}:{
  api:Api;project:number;version:number;draft:string[];add?:(term:string)=>void
}){
  const [params]=useSearchParams();
  const requested=Number(params.get("query_days"));
  const [days,setDays]=useState([1,7,30].includes(requested)?requested:7);
  const [added,setAdded]=useState("");
  const path=`openbrand/projects/${project}`;
  const feed=`/mentions?project=${project}&version=${version}`;
  const options={retry:false,refetchOnWindowFocus:false,gcTime:0};
  const key=["quality",project,version];
  const learning=useQuery<Learning>({...options,queryKey:[...key,"learning"],queryFn:()=>api(`${path}/relevance`)});
  const performance=useQuery<Performance>({...options,queryKey:[...key,"performance",days],queryFn:()=>api(`${path}/query-performance?days=${days}`)});
  const advice=useQuery<Advice>({...options,queryKey:[...key,"advice"],queryFn:()=>api(`${path}/recommendations`)});
  const queries=[learning,performance,advice];
  const stale=queries.some(q=>q.data&&q.data.version!==version);
  return <section className="ob-card quality-desk">
    <div className="quality-heading"><h2>Качество мониторинга</h2>
      <button type="button" disabled={queries.some(q=>q.isFetching)} onClick={()=>queries.forEach(q=>void q.refetch())}>Обновить показатели</button>
    </div>
    {stale?<p role="alert">Версия стратегии изменилась. Откройте проект заново.</p>:<>
      <p>Сохранённая версия {version}. Изменения в черновике не влияют на показатели.</p>
      {queries.some(q=>q.isError)&&<p role="alert">Часть данных недоступна. Обновите показатели.</p>}
      {queries.some(q=>q.isPending)&&<p role="status">Загружаем показатели…</p>}
      <div className="quality-grid">
        <section>
          {learning.isSuccess&&<Suggestions data={learning.data} feed={feed} draft={draft} add={add&&((term)=>{
            add(term);setAdded(term);
          })}/>}
          <div role="status">{added&&draft.includes(added)&&`«${added}» добавлено в черновик. Проверьте поле «Исключения» ниже.`}</div>
        </section>
        <section>
          <div className="quality-heading"><h3>Эффективность запросов</h3>
            <select value={days} aria-label="Период оценки запросов" onChange={e=>setDays(Number(e.target.value))}>
              <option value={1}>За сутки</option><option value={7}>За 7 дней</option><option value={30}>За 30 дней</option>
            </select>
          </div>
          {performance.isSuccess&&<Results key={days} report={performance.data} feed={feed}/>}
        </section>
      </div>
      {advice.isSuccess&&<>
        <h3>Рекомендации по стратегии</h3>
        <p>Последних сетевых сборов: {advice.data.runs}. {!advice.data.items.length&&"Пока нет оснований менять настройки."}</p>
        {advice.data.items.map((r,i)=><details key={i}>
          <summary>{r.message}</summary>
          {r.metrics.url&&<p>{r.metrics.url} · Ошибок: {r.metrics.failures}</p>}
          {r.metrics.processed!==undefined&&<p>Отсеяно: {r.metrics.rejected} из {r.metrics.processed}.</p>}
          {r.metrics.suggested!==undefined&&<p>{r.code==="increase_budget"?"Лимит текстов":"Интервал, мин"}: сейчас {r.metrics.current}, предлагается {r.metrics.suggested}.</p>}
          <p>Сборы: {r.run_ids.map(id=>`№${id}`).join(", ")}</p>
        </details>)}
      </>}
    </>}
  </section>;
}
