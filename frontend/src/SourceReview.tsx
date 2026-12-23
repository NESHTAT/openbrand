import {useState} from "react";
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
