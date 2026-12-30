import {useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {Link} from "react-router-dom";
import {safeUrl} from "./CompanyEvidence";

type Example={fingerprint:string;excerpt:string;link:string|null};
type Trend={status:string;increase_pp?:number;examples?:Example[]};
type Risk={
  version:number;status:string;priority:string|null;reasons:string[];actions:string[];
  timeline:{id:number;created:string;total:number;negative:number;status:string}[];
  trend?:Trend;story_status?:string;signal_examples?:Example[];
  stories?:{examples:Example[];actions:string[];recent:{negative:number;total:number}}[];
};
const labels:Record<string,string>={
  paused:"Мониторинг на паузе.",no_runs:"Пока нет плановых сборов.",
  initial:"Первый сбор. Для сравнения нужна история.",warming_up:"Накапливаем данные для сравнения.",
  recovery:"Сбор возобновился. Нужна новая серия наблюдений.",collection_gap:"Есть пропуск сбора. Проверьте подключения.",
  incomplete:"Сбор неполный.",interrupted:"Серия сборов прерывалась.",irregular_interval:"Интервалы между сборами различаются.",
  partial:"Оценка частичная.",small_sample:"Мало публикаций для сравнения.",query_mix_changed:"Изменился набор запросов.",
  incomplete_archive:"В архиве не хватает публикаций.",outside_window:"Период наблюдений превышает сутки.",
  sample_limit:"Превышен размер выборки.",evaluated:"Проверено.",
  volume_spike:"Всплеск публикаций",negative_shift:"Скачок доли негатива",
  persistent_negative_shift:"Устойчивый рост негатива",accelerating_story:"Ускорение негативного сюжета"
};
export const describe=(key:string)=>labels[key]??"Недостаточно данных.";

function Evidence({items}:{items:Example[]}){
  return <>{items.map(item=>{
    const url=safeUrl(item.link);
    return <blockquote key={item.fingerprint}>{item.excerpt}
      {url&&<> · <a href={url.href} target="_blank" rel="noopener noreferrer">{url.hostname}</a></>}
    </blockquote>;
  })}</>;
}

export default function RiskDesk({project,version,api}:{
  project:number;version:number;api:(path:string)=>Promise<Risk>;
}){
  const [selected,select]=useState<number>();
  const result=useQuery({
    queryKey:["project-risks",project,version],staleTime:30000,retry:false,refetchOnWindowFocus:false,
    queryFn:async()=>{
      const data=await api(`openbrand/projects/${project}/risks`);
      if(data.version!==version)throw Error("Версия изменилась. Откройте проект заново.");
      return data;
    }
  });
  const data=result.data;
  const run=data?.timeline.find(r=>r.id===selected)??data?.timeline.at(-1);
  const examples=[...(data?.trend?.examples??[]),...(data?.signal_examples??[])];
  const unique=[...new Map(examples.map(e=>[e.fingerprint,e])).values()];
  return <section className="ob-card risk-desk" aria-label="Репутационные риски">
    <div className="risk-title"><h2>Репутационные риски</h2>
      <button type="button" disabled={result.isFetching} onClick={()=>result.refetch()}>Обновить оценку</button>
    </div>
    {result.isError?<p role="alert">{result.error.message}</p>:!data?<p role="status">Проверяем сборы…</p>:<>
      <p role="status"><strong>{data.priority==="escalate"?"Передать на проверку":data.priority==="watch"?"Требует внимания":
        data.status==="evaluated"?"Сигналы не выявлены":describe(data.status)}</strong>
        {data.priority&&data.status==="partial"&&" · Оценка частичная."}</p>
      {data.reasons.length>0&&<p>{data.reasons.map(describe).join(" · ")}</p>}
      {data.trend?.increase_pp!=null&&<p>Доля негатива за три последних сбора относительно трёх предыдущих:{" "}
        <b>{data.trend.increase_pp>0?"+":""}{data.trend.increase_pp.toLocaleString("ru-RU")} п. п.</b></p>}
      {data.status==="partial"&&<p>Динамика: {describe(data.trend?.status??"")} Сюжеты: {describe(data.story_status??"")}</p>}
      {run&&<>
        <p>Доля негатива по плановым сборам · время на вашем устройстве</p>
        <div className="risk-runs" role="group" aria-label="Плановые сборы, от ранних к поздним">
          {data.timeline.map(r=><button type="button" key={r.id} aria-pressed={run.id===r.id} onClick={()=>select(r.id)}>
            <time dateTime={r.created}>{new Date(r.created).toLocaleString("ru-RU",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"})}</time>
            <b>{r.total?`${Math.round(100*r.negative/r.total)}%`:"—"}</b>
            <span aria-hidden="true" style={{width:`${r.total?100*r.negative/r.total:0}%`}}/>
          </button>)}
        </div>
        <p aria-live="polite">Сбор №{run.id} · Негативных: {run.negative} из {run.total}. {describe(run.status)}</p>
      </>}
      {data.actions.length>0&&<ul>{data.actions.map(a=><li key={a}>{a}</li>)}</ul>}
      {unique.length>0&&<details><summary>Примеры для проверки · {unique.length}</summary><Evidence items={unique}/></details>}
      {data.stories?.map((s,i)=><details key={i}>
        <summary>Сюжет {i+1} · негативных: {s.recent.negative} из {s.recent.total}</summary>
        <Evidence items={s.examples}/>{s.actions.map(a=><p key={a}>{a}</p>)}
      </details>)}
      <Link to={`/mentions?project=${project}&sentiment=negative`}>Открыть негативные упоминания проекта</Link>
    </>}
  </section>;
}
