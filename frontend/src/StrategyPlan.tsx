import {useState} from "react";
import {useQuery} from "@tanstack/react-query";

type Plan={
  version:number;scope:string;status:string;plan_id:string|null;examined:number;
  add_exclusions:string[];remove_queries:{query:string;retrieved:number}[];
  skipped:{term?:string;query?:string;reason:string}[];
  impact?:{retained:number;filtered_irrelevant:number;remaining_irrelevant:number;examples:{excerpt:string;fingerprint:string}[]};
};
type Period={version:number;total:number;reviewed:number;relevant:number;irrelevant:number;slots:number;expected_slots:number};
type Outcome={version:number;status:string;ready_at?:string;before:Period|null;after:Period|null;
  change:null|{relevant_pp:number;range_pp:number[];direction:string}};
const states:Record<string,string>={
  no_data:"Нет сетевых публикаций этой версии. Проведите плановый сбор.",
  archive_limit:"В архиве версии больше 500 сетевых публикаций. Частичной проверки недостаточно для применения.",
  no_changes:"Подходящих изменений нет. Проверьте оценки публикаций.",
  awaiting_start:"Версия на паузе. Проведите пробный сбор и запустите мониторинг в разделе «Проверка и запуск».",
  collecting:"Собираем данные. Конец периода:",
  incomplete_coverage:"Периоды покрыты не полностью. Сравнение недоступно.",
  insufficient_reviews:"Для сравнения в каждом периоде оцените минимум пять публикаций и не менее половины всех публикаций.",
  higher:"Доля выше",lower:"Доля ниже",uncertain:"Направление пока неясно",unchanged:"Доля не изменилась"
};
function Impact({plan}:{plan:Plan}){
  const impact=plan.impact;
  return <>
    <p role="status">{states[plan.status]}</p>
    {plan.add_exclusions.length>0&&<p><strong>Добавить в исключения:</strong> {plan.add_exclusions.join(", ")}</p>}
    {plan.remove_queries.map(q=><p key={q.query}><strong>Убрать запрос «{q.query}»</strong> · Найдено им: {q.retrieved}</p>)}
    {impact&&<>
      <div className="quality-grid">
        <section><strong>В архиве · {plan.examined}</strong><br/>Не по теме: {impact.filtered_irrelevant+impact.remaining_irrelevant}</section>
        <section><strong>Прошли бы отбор · {impact.retained}</strong><br/>Не по теме: {impact.remaining_irrelevant}</section>
      </div>
      <p>Отсеялось бы: {impact.filtered_irrelevant}. Расчёт по текстам не предсказывает выдачу источников. Архив сохранится.</p>
      {!!impact.examples.length&&<details><summary>Примеры отсеянных публикаций</summary>
        {impact.examples.map(e=><blockquote key={e.fingerprint}>{e.excerpt}</blockquote>)}</details>}
    </>}
    {plan.skipped.map((s,i)=><p key={i}>Пропущено «{s.term??s.query}»: {s.reason==="protected_publications"
      ?"затронет полезные или неоценённые публикации.":"недостаточно данных для безопасного удаления запроса."}</p>)}
  </>;
}

export default function StrategyPlan({api,path,version,blocked,apply,restore}:{
  api:(url:string)=>Promise<any>;path:string;version:number;blocked:boolean;
  apply:(approval:{version:number;scope:string;plan_id:string})=>void;restore:()=>void
}){
  const [scope,setScope]=useState("all");
  const [days,setDays]=useState(7);
  const url=`${path}/optimization`;
  const options={retry:false,refetchOnWindowFocus:false,gcTime:0};
  const preview=useQuery<Plan>({...options,enabled:false,queryKey:[url,version,scope],queryFn:()=>api(`${url}?scope=${scope}`)});
  const result=useQuery<Outcome>({...options,enabled:version>1,queryKey:[url,version,"outcome",days],queryFn:()=>api(`${url}/outcome?days=${days}`)});
  const plan=preview.isSuccess&&!preview.isFetching?preview.data:undefined;
  const report=result.data;
  const delta=report?.change;
  const stale=[plan,report].some(r=>r&&r.version!==version);
  return <section className="ob-card quality-desk strategy-plan">
    <h2>Оптимизация стратегии</h2>
    {blocked&&<p role="status">Перед сменой версии сохраните черновик или завершите работу с выбранным файлом.</p>}
    {stale?<p role="alert">Версия изменилась. Обновите проект.</p>:<>
      {result.isError&&<p role="alert">{result.error.message}</p>}
      {report&&report.status!=="not_optimized"&&<>
        <div className="quality-heading"><h3>До и после оптимизации</h3>
          <select aria-label="Длина каждого периода" value={days} onChange={e=>setDays(Number(e.target.value))}>
            <option value={1}>Сутки</option><option value={7}>7 дней</option><option value={30}>30 дней</option>
          </select>
        </div>
        <p>Сравниваем период перед изменением с таким же периодом после первого запуска.</p>
        <div className="quality-grid">{[report.before,report.after].map(p=>p&&<section key={p.version}>
          <strong>Версия {p.version} · Публикаций: {p.total}</strong><br/>
          По теме: {p.relevant} из {p.reviewed} оценённых<br/>Интервалов со сбором: {p.slots} из {p.expected_slots}
        </section>)}</div>
        {delta?<p>Изменение доли полезных среди оценённых: {delta.relevant_pp} п. п.
          {" "}{states[delta.direction]} с учётом всех вариантов оценки остальных публикаций
          (от {delta.range_pp[0]} до {delta.range_pp[1]} п. п.). Сравнение не устанавливает причину.</p>
          :<p>{states[report.status]} {report.status==="collecting"&&report.ready_at&&new Date(report.ready_at).toLocaleString("ru")}</p>}
        <div className="quality-heading">
          <button type="button" disabled={result.isFetching} onClick={()=>void result.refetch()}>Обновить сравнение</button>
          <button type="button" disabled={blocked} onClick={()=>{
            if(window.confirm(`Восстановить настройки версии ${version-1} в новой версии и приостановить мониторинг?`))restore();
          }}>Вернуть настройки версии {version-1}</button>
        </div>
      </>}
      <p>Проверим изменения на сетевых публикациях версии {version}. Защитим полезные и неоценённые тексты. Для удаления запросов учитываем поиск за 30 дней.</p>
      <div className="quality-heading">
        <select aria-label="Состав плана" value={scope} onChange={e=>setScope(e.target.value)}>
          <option value="all">Запросы и исключения</option><option value="queries">Только запросы</option>
          <option value="exclusions">Только исключения</option>
        </select>
        <button type="button" disabled={preview.isFetching} onClick={()=>void preview.refetch()}>
          {preview.isFetching?"Проверяем архив…":"Рассчитать план"}</button>
      </div>
      {preview.isError&&<p role="alert">{preview.error.message}</p>}
      {plan&&<Impact plan={plan}/>}
      {plan?.plan_id&&<button type="button" disabled={blocked} onClick={()=>{
        if(plan.plan_id&&window.confirm(`Создать версию ${version+1} по плану и приостановить мониторинг? Перед запуском потребуется пробный сбор.`))
          apply({version,scope:plan.scope,plan_id:plan.plan_id});
      }}>Применить план и приостановить</button>}
    </>}
  </section>;
}
