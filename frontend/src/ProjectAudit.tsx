import {useQuery} from "@tanstack/react-query";
import {Link,useSearchParams} from "react-router-dom";
import {describe} from "./RiskDesk";
import "./audit.css";

type Finding={priority:string;code:string;action:string;evidence:{
  incident?:number;run?:number;indices?:number[];slots?:number[];checks?:{slot:number}[]
}};
type Audit={version:number;active:boolean;as_of:string;days:number;priority:string|null;risk_status:string;
  limits:string[];runs_examined:number;mentions_examined:number;findings:Finding[];
  workload:{active:number;overdue:number;needs_assignment:number}};
const priority:Record<string,string>={urgent:"Срочно",attention:"Требует внимания",review:"Проверить"};
const limits:Record<string,string>={retention:"период превышает срок хранения",runs:"последние 50 сборов",
  mentions:"последние 500 публикаций",queries:"последние 120 сборов для анализа запросов"};

function route(f:Finding,project:number,days:number){
  const suffix=`?project=${project}`;
  switch(f.code){
    case "overdue":return `/incidents${suffix}&queue=overdue`;
    case "assignment":return `/incidents${suffix}&queue=unassigned`;
    case "open_risk":return `/incidents${suffix}&incident=${f.evidence.incident}`;
    case "risk":return `/analytics${suffix}`;
    case "paused":case "no_runs":return `/runs${suffix}`;
    case "refine":case "review_query":case "review_examples":return `/queries${suffix}&query_days=${days}`;
    default:{
      const slot=f.evidence.checks?.[0]?.slot??f.evidence.slots?.[0];
      return `/sources${suffix}&health_days=${days}${slot!==undefined?`&source_slot=${slot}`:""}`;
    }
  }
}
function detail({evidence:e}:Finding){
  const slots=e.slots??e.checks?.map(c=>c.slot);
  const numbers=(ids:number[])=>ids.map(id=>`№${id+1}`).join(", ");
  if(slots?.length)return `Источники: ${numbers(slots)}`;
  if(e.indices?.length)return `Запросы: ${numbers(e.indices)}`;
  if(e.incident)return `Инцидент №${e.incident}`;
  return e.run?`Сбор №${e.run}`:"";
}

export default function ProjectAudit({api,project,version,subject}:{
  api:(url:string)=>Promise<Audit>;project:number;version:number;subject:string
}){
  const [params,setParams]=useSearchParams();
  const requested=Number(params.get("audit_days"));
  const days=[1,7,30].includes(requested)?requested:7;
  const result=useQuery({queryKey:["audit",project,version,days],retry:false,gcTime:0,refetchOnWindowFocus:false,
    queryFn:()=>api(`openbrand/projects/${project}/audit?days=${days}`)});
  const data=result.data;
  const stale=data&&data.version!==version;
  const status=result.isError?"Проверка недоступна":stale?"Версия изменилась":!data?"Проверяем…":
    data.priority?Object.entries(priority).flatMap(([key,label])=>{
      const count=data.findings.filter(f=>f.priority===key).length;
      return count?[`${label}: ${count}`]:[];
    }).join(" · "):"Нет рекомендаций";
  return <details className="project-audit">
    <summary><strong>Аудит проекта</strong><span>{status}</span></summary>
    <div className="audit-tools">
      <select aria-label="Период аудита" value={days} onChange={event=>{
        params.set("audit_days",event.target.value);setParams(params,{replace:true});
      }}>
        <option value={1}>За сутки</option><option value={7}>За 7 дней</option><option value={30}>За 30 дней</option>
      </select>
      <button type="button" disabled={result.isFetching} onClick={()=>void result.refetch()}>Повторить аудит</button>
    </div>
    {result.isError?<p role="alert">{result.error.message}</p>:stale?<p role="alert">Обновите проект для проверки новой версии.</p>:
      !data?<p role="status">Проверяем журнал и очередь…</p>:<Report data={data} project={project} subject={subject}/>}
  </details>;
}

function Report({data:d,project,subject}:{data:Audit;project:number;subject:string}){
  const stamp=`Версия ${d.version} · ${new Date(d.as_of).toLocaleString("ru-RU")}`;
  const collection=`За период (${d.days} дн.) · Сборов: ${d.runs_examined} · Проверено публикаций: ${d.mentions_examined}`;
  const queue=`Активных инцидентов: ${d.workload.active} · Просрочено: ${d.workload.overdue} · Нужен ответственный: ${d.workload.needs_assignment}`;
  const risk=d.active?`Сбор включён. Оценка риска: ${describe(d.risk_status)}`:"Сбор на паузе. Текущий риск не оценён.";
  const note="Период относится к сборам и поиску. Риск и очередь показаны на момент проверки. Отсутствие рекомендаций не гарантирует полноту мониторинга.";
  const caveats=d.limits.length?`Ограничения: ${d.limits.map(k=>limits[k]).join("; ")}.`:"";
  const text=[`OpenBrand · Аудит проекта «${subject}» №${project}`,stamp,collection,risk,queue,caveats,
    ...d.findings.map(f=>`${priority[f.priority]}: ${f.action} ${detail(f)}`),note].filter(Boolean).join("\n\n");
  return <>
    <p>{stamp}</p>
    <div className="audit-grid"><section><strong>Мониторинг</strong><p>{collection}</p></section>
      <section><strong>Сейчас</strong><p>{risk}</p><p>{queue}</p></section></div>
    {caveats&&<p>{caveats}</p>}
    {d.findings.map(f=><Link className="audit-row" key={f.code} to={route(f,project,d.days)}>
      <strong>{priority[f.priority]}</strong><span>{f.action} {detail(f)}</span>
    </Link>)}
    <p>{note}</p>
    <a download={`OpenBrand-audit-${project}-v${d.version}.txt`} href={`data:text/plain;charset=utf-8,${encodeURIComponent(text)}`}>Скачать аудит в TXT</a>
  </>;
}
