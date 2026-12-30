import {useState} from "react";
import {useQuery} from "@tanstack/react-query";
import "./calendar-reports.css";

type Settings={version:number;revision:number;day_minute:number|null;week_minute:number|null};
type Digest={start:string;end:string;text:string;runs:number;coverage:string;change:unknown;
  brief?:{headline:string;actions:string[]}};
type Archive={version:number;items:Digest[]};
type Props={path:string;version:number;active:boolean;owner:boolean;api:(path:string,body?:Settings)=>Promise<any>};
const clock=(n:number)=>`${String(Math.floor(n/60)).padStart(2,"0")}:${String(n%60).padStart(2,"0")}`;
const date=(text:string)=>new Date(text).toLocaleDateString("ru-RU",{timeZone:"UTC"});

function Schedule({initial,owner,save}:{initial:Settings;owner:boolean;save:(s:Settings)=>Promise<Settings>}){
  const [draft,setDraft]=useState(initial);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  function update(key:keyof Settings,value:number|null){
    setDraft({...draft,[key]:value});
    setMessage("");
  }
  async function submit(){
    setBusy(true);
    try{
      setDraft(await save(draft));
      setMessage("Расписание сохранено.");
    }catch(error){setMessage((error as Error).message)}
    finally{setBusy(false)}
  }
  return <details>
    <summary>Расписание · UTC</summary>
    <p>Для всех версий проекта. Сводка за прошедшие сутки или неделю появится при первом запуске планировщика после указанного времени. Оставьте приложение включённым.</p>
    {(["day_minute","week_minute"] as const).map(key=>{
      const label=key==="day_minute"?"Каждый день":"По понедельникам";
      const n=draft[key];
      return <div className="calendar-line" key={key}>
        <label><input disabled={!owner||busy} type="checkbox" checked={n!==null}
          onChange={e=>update(key,e.target.checked?0:null)}/>{label}</label>
        {n!==null&&<input aria-label={`${label}, время UTC`} type="time" disabled={!owner||busy}
          value={clock(n)} onChange={e=>{
            if(e.target.value)update(key,e.target.valueAsNumber/60000);
          }}/>}
      </div>;
    })}
    {owner?<button type="button" disabled={busy} onClick={submit}>Сохранить расписание</button>:<p>Расписание меняет владелец проекта.</p>}
    <p role="status">{message}</p>
  </details>;
}

export default function CalendarReports({path,version,active,owner,api}:Props){
  const [period,setPeriod]=useState("day");
  const [end,setEnd]=useState("");
  const options={gcTime:0,retry:false,refetchOnWindowFocus:false};
  const settings=useQuery<Settings>({...options,queryKey:["schedule",path,version],
    queryFn:()=>api(`${path}/digest-schedule`)});
  const archive=useQuery<Archive>({...options,queryKey:["digests",path,version,period],
    queryFn:()=>api(`${path}/digests?period=${period}`)});
  const items=archive.data?.items??[];
  const item=end?items.find(d=>d.end===end):items[0];
  const error=settings.error??archive.error;
  const stale=[settings.data,archive.data].some(data=>data&&data.version!==version);
  return <section className="calendar-reports">
    <h2>Отчёты по расписанию</h2>
    {!active&&<p>Мониторинг на паузе. Новые сводки появятся после возобновления сбора.</p>}
    {error||stale?<p role="alert">{error?.message??"Версия изменилась. Обновите проект."}</p>:<>
      {settings.data&&<Schedule initial={settings.data} owner={owner} save={s=>api(`${path}/digest-schedule`,s)}/>}
      <div className="calendar-line">
        <select aria-label="Период отчёта" value={period} onChange={e=>{setPeriod(e.target.value);setEnd("")}}>
          <option value="day">За сутки</option><option value="week">За неделю</option>
        </select>
        {items.length>0&&<select aria-label="Архив отчётов" value={item?.end??""} onChange={e=>setEnd(e.target.value)}>
          {!item&&<option value="">Выберите дату</option>}
          {items.map(d=><option key={d.end} value={d.end}>{date(d.start)}
            {period==="week"&&` — ${date(new Date(Date.parse(d.end)-1).toISOString())}`}</option>)}
        </select>}
        <button type="button" disabled={archive.isFetching} onClick={()=>void archive.refetch()}>Обновить архив</button>
      </div>
      <p>Версия {version} · Последние 30 сводок в пределах срока хранения · UTC</p>
      {!archive.data?<p role="status">Загружаем архив…</p>:!item?<p role="status">{end?"Запись недоступна. Выберите другую дату.":"За этот период сводок пока нет."}</p>:<>
        <strong>Плановых сборов: {item.runs}</strong>
        <p>{item.text}</p>
        {!item.change&&item.coverage!=="no_runs"&&<p>Для сравнения нужны два полных периода подряд.</p>}
        {item.brief&&<><strong>{item.brief.headline}</strong>
          <ul>{item.brief.actions.map(action=><li key={action}>{action}</li>)}</ul></>}
        <div className="calendar-line">{["pdf","xlsx"].map(fmt=><a key={fmt} download
          href={`/api/v1/${path}/report/${fmt}?period=${period}&version=${version}&period_end=${item.end.slice(0,10)}`}>
          Скачать {fmt==="pdf"?"PDF":"Excel"}</a>)}</div>
      </>}
    </>}
  </section>;
}
