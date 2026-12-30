import {useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {Link,useSearchParams} from "react-router-dom";
import {FlaskConical, Plus} from "lucide-react";

type Source = {kind:string;url:string;approved?:boolean;allow_ai?:boolean;auth_required?:boolean|null};
type Lead = {label:string;url:string;origin:string;next_step:string;source:Source|null};
type Sample = {
  slot:number;url:string;status:"evaluated"|"skipped"|"error";reason?:string;
  evaluated:number;matched:number;additional:number;overlap:number;partial:boolean;
  groups:number;useful_rate:number;
  rejected:Record<string,number>;examples:{excerpt:string}[];
};
type Comparison = {sources:Sample[];ranking:number[];unique_matches:number;evaluated:number};
const explanations:Record<string,string>={
  host_policy:"Домен не разрешён настройками сервера.",
  public_export:"Для Telegram доступен импорт экспорта публичного канала.",
  provider_or_import:"Для VK нужен разрешённый поставщик или импорт файла.",
  restricted:"Доступ ограничен.",file:"Файл проверяется при импорте.",
  unapproved:"Сбор не разрешён.",duplicate_source:"Повтор адреса.",
  limit:"Достигнут лимит проверки.",robots_policy:"Сбор запрещён правилами сайта.",
  timeout:"Время ожидания истекло.",rate_limited:"Источник ограничил частоту запросов.",
  upstream:"Источник недоступен.",invalid_response:"Не удалось разобрать ответ.",
};
const rejected:Record<string,string>={
  language:"Другой язык",identity:"Нет названия объекта",context:"Нет контекста",
  queries:"Не совпали запросы",excluded:"Исключения",empty:"Пустой текст",
};

type Check={run:number;status:string;reason:string|null;retry_at:string|null};
type Health={
  version:number;active:boolean;runs:number;runs_truncated:boolean;retention_limited:boolean;
  interval_minutes:number;latest_run:string|null;long_silence:boolean|null;
  interval_gaps:{after:number;before:number;minutes:number}[];
  sources:{slot:number;url:string;approved:boolean;latest:string;verified:number;complete:number;accepted:number;
    measured:number;processed:number|null;rejected:Record<string,number>|null;gaps:Check[];unconfirmed_queries?:string[]}[];
  review:{context_configured:boolean;examined:number;truncated:boolean;without_context:number|null;pending:number|null;
    examples:{fingerprint:string;excerpt:string}[]};
  unconfigured_candidates:Lead[];
};
const states:Record<string,string>={no_data:"Нет сборов",missing:"Нет записи",verified:"Ответ получен",
  unchecked:"Не проверен",backoff:"Ожидание повтора",error:"Ошибка"};
const localTime=(time:string)=>new Date(time).toLocaleString("ru-RU",{dateStyle:"short",timeStyle:"short"});

export function SourceHealth({project,version,api,sources,add}:{
  project:number;version:number;api:(path:string)=>Promise<Health>;sources:Source[];add?:(s:Source)=>void
}){
  const [params,setParams]=useSearchParams();
  const period=Number(params.get("health_days"));
  const days=[1,7,30].includes(period)?period:7;
  const result=useQuery({
    queryKey:["source-health",project,version,days],retry:false,gcTime:0,refetchOnWindowFocus:false,
    queryFn:()=>api(`openbrand/projects/${project}/quality?days=${days}`)
  });
  const data=result.data;
  return <section className="ob-card quality-desk source-health">
    <div className="quality-heading">
      <h2>Диагностика источников</h2>
      <select aria-label="Период диагностики" value={days} onChange={e=>{
        params.set("health_days",e.target.value);setParams(params,{replace:true});
      }}>
        <option value={1}>За сутки</option><option value={7}>За 7 дней</option><option value={30}>За 30 дней</option>
      </select>
      <button type="button" disabled={result.isFetching} onClick={()=>void result.refetch()}>Обновить диагностику</button>
    </div>
    <p>Плановые сборы версии {version}. Черновик, пробы и импорт не учитываются. Обновление читает журнал без запросов к сайтам.</p>
    {result.isError?<p role="alert">{result.error.message}</p>:!data?<p role="status">Читаем журнал…</p>:
      data.version!==version?<p role="alert">Версия изменилась. Обновите проект.</p>:<>
        <div className="quality-grid">
          <section><strong>{data.active?"Сбор включён":"Сбор на паузе"} · Интервал: {data.interval_minutes} мин</strong>
            <p>{data.latest_run?`Последний сбор в периоде: ${localTime(data.latest_run)}`:"В периоде нет плановых сборов."}</p>
            {data.long_silence&&<p role="status">После последнего сбора прошло больше полутора интервалов. Проверьте расписание.</p>}
          </section>
          <section><strong>Сборов: {data.runs} · Перерывов: {data.interval_gaps.length}</strong>
            <p>Перерыв длиннее полутора интервалов может быть плановой паузой.</p>
            {data.interval_gaps.length>0&&<details><summary>Когда были перерывы</summary>
              {data.interval_gaps.map(g=><p key={g.after}>Между сборами №{g.after} и №{g.before}: {g.minutes} мин</p>)}
            </details>}
          </section>
        </div>
        {data.runs_truncated&&<p>Показаны только последние 50 сборов.</p>}
        {data.retention_limited&&<p>Период превышает срок хранения данных.</p>}
        {!data.sources.length&&<p>В сохранённой версии нет сетевых источников.</p>}
        {data.sources.map(s=><details key={s.slot} open={params.get("source_slot")===String(s.slot)}>
          <summary>№{s.slot+1} · {states[s.latest]} · Полных ответов: {s.complete} из {data.runs}
            <span className="health-url">{s.url}</span></summary>
          <p>{s.approved?"Сбор разрешён":"Нет разрешения на сбор"} · Получено ответов: {s.verified} · Принято публикаций: {s.accepted}</p>
          {s.processed!==null&&<p>Обработано текстов: {s.processed} (ответов с детализацией: {s.measured}).
            {Object.entries(s.rejected??{}).map(([k,n])=><span key={k}> {rejected[k]??"Другие причины"}: {n}.</span>)}</p>}
          {!!s.unconfirmed_queries?.length&&<p>Запросы без полного ответа: {s.unconfirmed_queries.join(" · ")}</p>}
          {s.gaps.map(g=><p key={g.run}>Сбор №{g.run} · {g.status==="verified"?"Неполная обработка":states[g.status]}
            {g.reason&&` · ${explanations[g.reason]??"Проверьте настройки источника."}`}
            {g.retry_at&&` · Повтор не ранее ${localTime(g.retry_at)}`}</p>)}
        </details>)}
        {data.review.context_configured&&<>
          <h3>Совпадения без контекста</h3>
          <p>Проверено: {data.review.examined}. Только название без тем, продуктов, регионов или ключевых слов: {data.review.without_context}. Без оценки: {data.review.pending}.</p>
          {data.review.truncated&&<p>Проверены только последние 500 публикаций.</p>}
          <div className="health-examples">{data.review.examples.map(p=><blockquote key={p.fingerprint}>{p.excerpt}<br/>
            <Link to={`/mentions?project=${project}&version=${version}&fingerprint=${p.fingerprint}&health_days=${days}`}>Проверить публикацию</Link>
          </blockquote>)}</div>
        </>}
        {add&&<SourceCandidates leads={data.unconfigured_candidates} sources={sources} add={add}/>}
      </>}
  </section>;
}

export function SourceCandidates({leads,sources,add}:{
  leads:Lead[];sources:Source[];add:(source:Source)=>void;
}){
  if(!leads.length)return null;
  return <section className="source-review">
    <h3>Найдено в Wikidata · {leads.length}</h3>
    <p className="setup-help">Проверьте, кому принадлежит адрес. Добавление в черновик не разрешает сбор.</p>
    {leads.map(lead=>{
      const added=sources.some(s=>s.url===lead.url);
      const source=lead.source;
      return <div className="review-row" key={lead.url}>
        <div>
          <strong>{lead.label}</strong>
          {lead.origin.startsWith("https://www.wikidata.org/")&&
            <a href={lead.origin} target="_blank" rel="noreferrer">Основание</a>}
          <div className="review-address">{lead.url}</div>
        </div>
        {source&&lead.next_step==="review"?
          <button type="button" disabled={added||sources.length>=10}
            onClick={()=>add({...source,approved:false,allow_ai:false})}>
            {!added&&<Plus size={16} aria-hidden="true"/>}
            {added?"В черновике":sources.length>=10?"Лимит: 10":"Добавить в черновик"}
          </button>:<span>{explanations[lead.next_step]??"Требуется ручная проверка."}</span>}
      </div>;
    })}
  </section>;
}

export function SourceReview({config,api}:{
  config:Record<string,any>;api:(path:string,body:unknown)=>Promise<Comparison>;
}){
  const [busy,setBusy]=useState(false);
  const [last,setLast]=useState<{draft:typeof config;result?:Comparison;error?:string}>();
  const current=last?.draft===config?last:undefined;
  const result=current?.result;
  const eligible=(config.sources as Source[]).filter(s=>s.kind!=="file"&&s.approved&&!s.auth_required);
  if(!config.sources.length)return null;
  async function check(){
    setBusy(true);
    setLast(undefined);
    try{
      const result=await api("openbrand/sources/evaluate",config);
      setLast({draft:config,result});
    }catch(error){
      setLast({draft:config,error:(error as Error).message});
    }finally{setBusy(false)}
  }
  return <section className="source-review">
    <h3>Проверка на выборке</h3>
    <p className="setup-help">До 30 разных текстов с каждого разрешённого источника в пределах бюджета проекта.
      Публикации не сохраняются, мониторинг не запускается.
      {eligible.some(s=>s.kind==="search"||s.kind==="search_rss")&&" Поисковый сервис получит текст запроса."}</p>
    {!eligible.length&&<p className="setup-help">Для проверки нужен сетевой источник с разрешением на сбор без авторизации.</p>}
    <button type="button" disabled={busy||!eligible.length||!config.subject.trim()} onClick={check}>
      <FlaskConical size={16} aria-hidden="true"/>{busy?"Проверяем источники…":"Проверить источники"}
    </button>
    {current?.error&&<p role="alert">{current.error}</p>}
    {result&&<div className="sample-results">
      <p role="status">Проверено текстов: {result.evaluated} · Групп совпадений: {result.unique_matches}</p>
      <p className="setup-help">Похожие публикации считаем одной группой. Выше — источники, которые добавляют больше новых групп. Доля новых — их число от всех проверенных текстов источника.</p>
      {[...result.ranking.map(slot=>result.sources[slot]),...result.sources.filter(s=>s.status!=="evaluated")].map(s=>
        <div key={s.slot} className="sample-row">
          <strong>Источник {String(s.slot+1).padStart(2,"0")}</strong>
          <div className="review-address">{s.url}</div>
          {s.status==="evaluated"?<>
            <p><b>Новых групп: {s.additional} · Доля новых: {Math.round(s.useful_rate*100)}%</b></p>
            <p>Подходит: {s.matched} из {s.evaluated}{s.partial?" · Часть выборки":""} · Групп у источников выше: {s.overlap}</p>
            {s.matched>s.groups&&<p>Возможных перепечаток внутри источника: {s.matched-s.groups}</p>}
            {Object.entries(s.rejected).map(([reason,n])=><div key={reason}>{rejected[reason]??reason}: {n}</div>)}
            {s.examples.length>0&&<details><summary>Примеры совпадений</summary>
              {s.examples.map(({excerpt},i)=><blockquote key={i}>{excerpt}</blockquote>)}
            </details>}
          </>:<p>{s.status==="error"?"Ошибка":"Пропущен"} · {explanations[s.reason??""]??"Проверка не завершена."}</p>}
        </div>)}
    </div>}
  </section>;
}
