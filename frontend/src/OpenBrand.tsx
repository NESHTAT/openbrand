import { useEffect, useRef, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  Radar, Newspaper, SlidersHorizontal, Pause, Radio,
  Plus, LayoutGrid, List, RefreshCw, ArrowRight,
  X, Search, Save, FlaskConical, Play, FileUp, RotateCcw, Trash2, Clock3, Archive, ListChecks, Sparkles, ShieldCheck,
} from "lucide-react";
import "./openbrand.css";
import ProjectFeed from "./ProjectFeed";
import QualityDesk from "./QualityDesk";
import StrategyPlan from "./StrategyPlan";
import Incidents,{IncidentNotice} from "./Incidents";
import {SourceCandidates,SourceReview,SourceHealth} from "./SourceReview";
import InsightMetrics,{ReportShelf} from "./InsightMetrics";
import RiskDesk from "./RiskDesk";
import VoiceDesk from "./VoiceDesk";
import Briefing,{Answer,type Reply} from "./Briefing";
import Notifications from "./Notifications";
import CompanyProfile from "./CompanyProfile";
import ProjectAudit from "./ProjectAudit";
import MonitoringCenter from "./MonitoringCenter";
import CalendarReports from "./CalendarReports";
import ProjectFolder from "./ProjectFolder";
import SectionPlate from "./SectionPlate";
import AccountProfile from "./AccountProfile";
import {useQueryClient} from "@tanstack/react-query";

type Row = Record<string, any>;
type Api = (path: string, body?: unknown) => Promise<any>;
export const paths = ["/projects","/dashboard","/objects","/mentions","/sources","/queries",
  "/strategy","/analytics","/incidents","/competitors","/assistant","/reports","/runs","/settings","/admin","/profile"];
export const sections = [
  "Проекты",
  "Обзор",
  "Объекты мониторинга",
  "Упоминания",
  "Источники",
  "Поисковые запросы",
  "Стратегия мониторинга",
  "Аналитика",
  "События и инциденты",
  "Конкуренты",
  "AI-аналитик",
  "Отчёты",
  "Автоматизация",
  "Настройки",
  "Административная панель",
  "Мой профиль",
];
const base = "openbrand/projects";
const empty = {
  subject: "",
  mode: "Hybrid",
  sources: [],
  languages: ["ru"],
  interval: 360,
  budget: 100,
  retention: 90,
};
const labels: Row = {
  aliases: "Другие названия и компании",
  brands: "Бренды",
  products: "Продукты",
  competitors: "Конкуренты",
  regions: "География",
  languages: "Языки · коды ISO",
  categories: "Категории",
  keywords: "Ключевые слова",
  exclude: "Исключения",
  queries: "Поисковые запросы",
  goals: "Цели мониторинга",
};
const date = (v: string) => new Date(v).toLocaleString("ru");
const sourceStates:Record<string,string>={
  verified:"Проверен",unchecked:"Не проверен",backoff:"Ожидает повтора",error:"Ошибка",
};
const limits:Record<string,[number,number]>={interval:[15,43200],budget:[1,500],retention:[1,3650]};
const optionNames:Record<string,string>={
  Hybrid:"Гибридный",Automatic:"Автоматический",Manual:"Ручной",
  events:"События",negative:"Негативные упоминания",off:"Выключены",
  subject:"По объекту",context:"По объекту и контексту",
  rules:"Локальные правила",corporate:"Корпоративный AI",
  json:"JSON",text:"TXT",
};
function ProfileFacts({facts}:{facts:Row[]}) {
  return facts.map((f,i)=><p key={i}>
    {f.field}: {f.value} ·{" "}
    <a href={f.url} rel="noreferrer" target="_blank">Wikidata · {date(f.fetched)}</a>
    {" · "}{f.status==="user_confirmed"?"Подтверждено пользователем":"Один источник"}
  </p>);
}

function ProfileSummary({config}:{config:Row}) {
  const fields=["aliases","brands","products","regions","competitors"].filter(key=>config[key]?.length);
  return (
    <div className="profile-grid">
      <section>
        <h3>Сведения из открытых источников</h3>
        {config.facts?.length ? <ProfileFacts facts={config.facts}/> :
          <p>В профиле пока нет сведений из Wikidata.</p>}
      </section>
      <section>
        <h3>Что отслеживаем</h3>
        {fields.map(key=><p key={key}>{labels[key]}: {config[key].join(", ")}</p>)}
        <p>Поисковые запросы: {config.queries?.join(" · ") || "не заданы"}</p>
      </section>
    </div>
  );
}
const rate = (v: number | null) =>
  v == null ? "—" : `${Math.round(v * 100)}%`;

const reasons:Record<string,string>={
  matched:"Текст проходит фильтры",
  excluded:"Сработало исключение",
  identity:"Не найдено название объекта, бренда или его вариант",
  context:"Нет совпадений по ключевым словам, продуктам, категориям или географии",
  queries:"Ни один запрос не совпал по всем словам",
  empty:"Нет текста для проверки",
};
const tones:Record<string,string>={positive:"Позитивная",negative:"Негативная",neutral:"Нейтральная"};
function RulePreview({api,config}:{api:Api;config:Row}){
  const [text,setText]=useState("");
  const [busy,setBusy]=useState(false);
  const [last,setLast]=useState<{config:Row;text:string;result?:Row;error?:string}>();
  const current=last?.config===config&&last.text===text?last:undefined;
  const result=current?.result;
  const details=result?.analysis??result;
  async function check(){
    setBusy(true);
    setLast(undefined);
    try{
      const result=await api("openbrand/strategy/preview",{config,text});
      setLast({config,text,result});
    }catch(error){setLast({config,text,error:(error as Error).message})}
    finally{setBusy(false)}
  }
  return <details className="ob-card rule-preview">
    <summary><Radar size={17}/> Проверить правила на тексте</summary>
    <p>Проверка по текущим полям формы. Текст не добавляется в ленту и не передаётся AI.</p>
    <label>Текст публикации
      <textarea rows={4} maxLength={10000} value={text} placeholder="Вставьте пример новости или отзыва"
        onChange={event=>setText(event.target.value)}/>
    </label>
    <div className="ob-line">
      <button disabled={busy||!config.subject.trim()||!text.trim()} onClick={check}>
        {busy?"Проверяем…":"Проверить текст"}
      </button>
      <small>{config.subject.trim()?`${text.length} / 10 000`:"Сначала укажите компанию или тему"}</small>
    </div>
    {current?.error&&<p role="alert">{current.error}</p>}
    {result&&<div className="rule-result" role="status">
      <strong>{reasons[result.reason]}</strong>
      {details.sentiment&&<p>Тональность: {tones[details.sentiment]}</p>}
      {Object.entries({excluded:"Исключения",identity:"Объект",context:"Контекст",queries:"Запросы",
        evidence:"Основание оценки",events:"События",competitors:"Конкуренты"}).map(([key,title])=>
        details[key]?.length>0&&<p key={key}>{title}: {details[key].join(" · ")}</p>)}
    </div>}
  </details>;
}

const sourceMethods:Record<string,string> = {
  wikidata:"Сайт из Wikidata", operator_template:"Поисковая лента оператора", directory:"Каталог источников",
};
const checkNames:Record<string,string> = {
  wikidata:"Профиль Wikidata", peers:"Поиск похожих объектов", directory:"Каталог источников",
  search_rss:"Поисковая лента",
};
function ResearchSummary({report,config,add}:{report:Row;config:Row;add:(name:string)=>void}){
  const competitors:string[]=config.competitors || [];
  const checks:Row[]=report.checks || [];
  const peers:Row[]=report.peers || [];
  const sources:Row[]=config.sources;
  const ready=sources.filter(s=>s.kind!=="file" && s.approved && !s.auth_required);
  return <section className="ob-card research-summary">
    <small>ЧЕРНОВИК СТРАТЕГИИ</small>
    <h2>{config.subject}</h2>
    <div className="ob-stats">
      <div><b>{config.facts?.length || 0}</b> Сведений в профиле</div>
      <div><b>{config.queries?.filter(Boolean).length || 0}</b> Поисковых запросов</div>
      <div><b>{sources.length}</b> Источников в проекте</div>
    </div>
    {report.resolution==="not_found" && <p>Совпадения в Wikidata не найдены. Проверьте варианты названия и заполните профиль вручную.</p>}
    {report.resolution==="unavailable" && <p>Внешний профиль недоступен. Запросы подготовлены по локальным правилам.</p>}
    {checks.filter(c=>c.status==="error").map(c=><p key={c.kind}>
      {checkNames[c.kind] || c.kind}: {c.reason==="timeout"?"истекло время ожидания":"проверка не завершена"}.
    </p>)}
    <p>{!sources.length?"Добавьте источник для пробного сбора или выберите импорт файла.":
      `Сетевых источников с разрешением на сбор без авторизации: ${ready.length}. Проверьте доступ и условия в разделе «Источники» ниже.`}</p>
    {peers.length>0 && <>
      <h3>Кого сравнить</h3>
      <p>Совпадения в Wikidata не доказывают конкуренцию. Выберите подходящие названия для поля «Конкуренты», затем нажмите «Сформировать стратегию», чтобы дополнить запросы.</p>
      {peers.map(peer=>{
        const added=competitors.some(name=>name.trim().toLowerCase()===peer.name.toLowerCase());
        return <div key={peer.url} className="ob-line peer">
          <div><strong>{peer.name}</strong>
            <a href={peer.url} target="_blank" rel="noreferrer">Wikidata · {peer.industry} · {peer.overlap.join(", ")}</a>
          </div>
          <button disabled={added||competitors.length>=60} onClick={()=>add(peer.name)}>
            {added?"Добавлено":"Добавить к конкурентам"}
          </button>
        </div>;
      })}
    </>}
    {!peers.length && checks.some(c=>c.kind==="peers"&&c.status==="ok") &&
      <p>В проверенной выборке подходящих объектов для сравнения нет.</p>}
  </section>;
}

export default function OpenBrand({ api, user, overview }: { api: Api; user: Row; overview:(project:Row)=>ReactNode }) {
  const loc=useLocation(), navigate=useNavigate();
  const cache=useQueryClient();
  const tab=paths.indexOf(loc.pathname);
  const storageKey=`openbrand:project:${user.id}`;
  const scoped=[1,3,4,5,7,8,11,12].includes(tab);
  const requested=scoped?new URLSearchParams(loc.search).get("project"):null;
  function go(next:number){navigate(paths[next]);setError("")}
  const [list, setList] = useState<Row[]>([]),
    [project, setProject] = useState<Row | null>(null);
  const [projectFilter,setProjectFilter]=useState("");
  const [projectStatus,setProjectStatus]=useState<"all"|"active"|"paused">("all");
  const [projectView,setProjectView]=useState<"grid"|"list">("grid");
  const [config, setConfig] = useState<Row>(empty);
  const [report,setReport]=useState<Row|null>(null);
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [choices, setChoices] = useState<Row[]>([]),
    [answer, setAnswer] = useState<Reply|null>(null);
  const [file, setFile] = useState<{name:string;data:string}|null>(null),
    [question, setQuestion] = useState("");
  const fileInput=useRef<HTMLInputElement>(null);
  const returnFileFocus=useRef(false);
  useEffect(()=>{
    if(busy||!returnFileFocus.current)return;
    returnFileFocus.current=false;
    if(document.activeElement===document.body)fileInput.current?.focus();
  },[busy]);
  const writable = ["admin", "super", "manager", "analyst"].includes(user.role);
  const canEditProject=writable&&project?.access==="owner";
  const canRun=canEditProject||(writable&&project?.access==="operator");
  const canConfigure=project?canEditProject:writable;
  const corporate=project?.config.provider==="corporate";
  const dirty = JSON.stringify(config) !== JSON.stringify(project?.config);
  const path = base + "/" + project?.id;
  const latest = project?.runs.find((r: Row) => r.version === project.version);
  const trial = project?.runs.find(
    (r: Row) => r.version === project.version && r.trial,
  );
  const change = (x: Row) => setConfig({ ...config, ...x });
  async function run(task: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await task();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function refresh() {
    setList(await api(base));
  }
  useEffect(() => {
    void run(async()=>{
      const projects:Row[]=await api(base);
      setList(projects);
      const selected=projects.find(p=>String(p.id)===(requested??sessionStorage.getItem(storageKey)));
      if(selected) await open(selected.id,-1);
    });
  }, []);
  useEffect(()=>{
    if(!scoped||!project||requested!==null||busy)return;
    const params=new URLSearchParams(loc.search);
    params.set("project",String(project.id));
    navigate({pathname:loc.pathname,search:`?${params}`},{replace:true});
  },[scoped,project,requested,busy,loc.pathname,loc.search,navigate]);
  function clearFile(){
    setFile(null);
    if(fileInput.current)fileInput.current.value="";
  }
  async function open(id: number, next = 1, keepTrialFile = false) {
    const data = await api(`${base}/${id}?preview=false`);
    sessionStorage.setItem(storageKey,String(id));
    setProject(data);
    setConfig(data.config);
    setReport(null);
    setAnswer(null);
    setQuestion("");
    if(!keepTrialFile||project?.id!==data.id||project?.version!==data.version||
      !writable||!["owner","operator"].includes(data.access))clearFile();
    setChoices([]);
    if(next>=0)go(next);
  }
  function command(action: string, extra: Row = {}, next = tab) {
    void run(async () => {
      const result = await api(path, {
        action,
        version: project?.version,
        ...extra,
      });
      if(action==="import"||action==="delete"){
        clearFile();
        void cache.invalidateQueries({queryKey:["notifications",user.id]});
      }
      if (action === "ask") {
        setAnswer(result);
        return;
      }
      if (action === "delete") {
        sessionStorage.removeItem(storageKey);
        setProject(null);
        setConfig(empty);
        setReport(null);
        setChoices([]);
        go(0);
      } else await open(project!.id, next, action==="test");
      await refresh();
    });
  }
  function research(entity = config.entity || "") {
    void run(async () => {
      setReport(null);
      const result = await api("openbrand/research", { ...config, entity });
      setChoices(result.candidates || []);
      if (result.config) {
        setReport(result);
        setConfig(result.config);
        go(6);
      }
    });
  }
  const field = (k: string) => (
    <label key={k}>
      {labels[k]}
      <textarea
        rows={k === "queries" ? 6 : 2}
        readOnly={!canConfigure}
        placeholder={k==="goals"?"Например, отслеживать отзывы о продукте":undefined}
        value={(config[k] || []).join("\n")}
        onChange={(e) => change({ [k]: e.target.value ? e.target.value.split("\n") : [] })}
      />
    </label>
  );
  function select(key: string, label: string, values: string[]) {
    return (
      <label>
        {label}
        <select
          value={config[key] || values[0]}
          onChange={(e) => change({ [key]: e.target.value })}
        >
          {values.map((v) => (
            <option key={v} value={v}>{optionNames[v]??v}</option>
          ))}
        </select>
      </label>
    );
  }
  const sources = config.sources as Row[];
  function editSource(i: number, s: Row) {
    change({ sources: sources.map((x, j) => (i === j ? { ...x, ...s } : x)) });
  }
  const sourceEditor = (
    <div className="ob-card source-list" id="source-settings" tabIndex={-1}>
      <h2>Подключения <small>{sources.length} / 10</small></h2>
      <p className="setup-help">Разрешение на сбор не подтверждает доступность сайта. Проверьте подключение пробным сбором.</p>
      {canConfigure&&config.mode!=="Manual"&&<SourceCandidates leads={report?.source_candidates??[]}
        sources={config.sources} add={source=>change({sources:[...sources,source]})}/>}
      {!sources.length&&<p>Источники пока не добавлены.</p>}
      {sources.map((s, i) => (
        <div className="ob-source" key={i} role="group" aria-label={`Источник ${i+1}`}>
          <div className="source-index">
            <span>Источник {String(i+1).padStart(2,"0")}</span>
            <span>{s.kind==="file"?"Импорт файла":s.approved?"Сбор разрешён":"Нет разрешения на сбор"}</span>
          </div>
          <select
            aria-label="Подключение"
            value={s.kind}
            onChange={(e) =>
              editSource(i, {
                kind: e.target.value,
                url: e.target.value === "file" ? "file:import" : "",
                approved: false,
                allow_ai: false,
              })
            }
          >
            {["rss", "search_rss", "jsonfeed", "http", "api", "search", "dynamic", "discourse", "reviews", "vk_wall", "file"].map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
          {!canConfigure?<span className="source-address">{s.url}</span>:<input
            aria-label="URL"
            value={s.url}
            disabled={s.kind === "file"}
            placeholder="https://…"
            onChange={(e) =>
              editSource(i, {
                url: e.target.value,
                approved: false,
                allow_ai: false,
              })
            }
          />}
          {canConfigure&&<button
            aria-label="Убрать"
            onClick={() =>
              change({ sources: sources.filter((_, j) => i !== j) })
            }
          >
            <X size={15} />
          </button>}
          {s.kind !== "file" && (
            <label>
              <input
                type="checkbox"
                checked={!!s.approved}
                onChange={(e) => editSource(i, { approved: e.target.checked })}
              />
              Разрешён публичный сбор · {s.channel || "custom"} ·{" "}
              {s.topic || "тема не указана"} ·{" "}
              {s.geography || "регион не указан"} ·{" "}
              {s.restrictions || "условия требуют проверки"}{" "}
              {s.auth_required ? "· Нужна авторизация" : ""}
              {report?.evidence?.[s.url]?.map((ref:Row)=>
                <span key={ref.method}> · {sourceMethods[ref.method] || ref.method}</span>)}
            </label>
          )}
          {s.kind !== "file" && config.provider === "corporate" && (
            <label>
              <input
                type="checkbox"
                checked={!!s.allow_ai}
                onChange={(e) => editSource(i, { allow_ai: e.target.checked })}
              />
              Разрешить передачу текста корпоративному AI для классификации
            </label>
          )}
        </div>
      ))}
      <button
        disabled={sources.length>=10}
        onClick={() =>
          change({ sources: [...sources, { kind: "rss", url: "" }] })
        }
      >
        <Plus size={15} /> Добавить источник
      </button>
      {config.mode !== "Manual" && (
        <button
          disabled={sources.length>=10}
          onClick={() =>
            run(async () => {
              const found = await api("openbrand/sources", config);
              if (found.length === sources.length)
                throw Error(
                  "Новых источников не найдено. Проверьте каталог или разрешите проверку HTTP-страницы.",
                );
              change({ sources: found });
            })
          }
        >
          <Search size={16} aria-hidden="true"/> Искать в каталоге и на первом разрешённом сайте
        </button>
      )}
      <p>
        HTTPS на разрешённых доменах. Для search и search_rss укажите {"{q}"} в URL. Для
        файла выберите file.
      </p>
      {canConfigure&&<SourceReview config={config} api={api}/>}
    </div>
  );
  const settings = (
    <div className="ob-card monitor-parameters">
      <h2>Параметры мониторинга</h2>
      <div className="ob-fields schedule-fields">
      {([
        ["interval","Интервал, мин",Clock3],
        ["budget","Записей за запуск",ListChecks],
        ["retention","Хранение, дней",Archive],
      ] as const).map(([k, l, Icon]) => (
        <label key={k}>
          <span><Icon size={16} aria-hidden="true"/>{l}</span>
          <input
            type="number"
            min={limits[k][0]}
            max={limits[k][1]}
            value={config[k]}
            onChange={(e) => change({ [k]: Number(e.target.value) })}
          />
          <small>{limits[k][0]}–{limits[k][1]}</small>
        </label>
      ))}
      </div>
      <h3>Анализ и доставка</h3>
      <div className="ob-fields">
      {select("relevance", "Релевантность", ["subject", "context"])}
      {select("provider", "Аналитик", ["rules", "corporate"])}
      {select("notify", "Всплывающие уведомления", ["events", "negative", "off"])}
      {select("report", "Отчёт", ["json", "text"])}
      </div>
    </div>
  );
  const edit = [2, 4, 5, 6, 9, 13].includes(tab);
  const searchTerm=list.length>=4?projectFilter.trim().toLowerCase():"";
  const matches=searchTerm?list.filter(p=>p.subject.toLowerCase().includes(searchTerm)):list;
  const activeCount=matches.filter(p=>p.active).length;
  const filteredProjects=projectStatus==="all"?matches:matches.filter(p=>!!p.active===(projectStatus==="active"));
  const stats = project?.totals;
  const result = latest?.result;
  function createProject(){
    sessionStorage.removeItem(storageKey);
    setProject(null);setConfig(empty);setFile(null);setChoices([]);setReport(null);setAnswer(null);setQuestion("");go(2);
  }
  const access=project?{api,project:project.id,version:project.version,uid:user.id,owner:canEditProject,write:canRun}:null;
  const notifications=<><IncidentNotice api={api} uid={user.id}/><Notifications api={api} uid={user.id} openFeed={id=>{
    const url=`/mentions?alerts=true&project=${id}`;
    const hasDraft=project?dirty:JSON.stringify(config)!==JSON.stringify(empty);
    if(busy||((hasDraft||file)&&id!==project?.id)){
      window.open(url,"_blank","noopener");
      return;
    }
    void run(async()=>{
      if(id!==project?.id)await open(id,-1);
      void cache.invalidateQueries({queryKey:["feed",`${base}/${id}`]});
      navigate(url);
    });
  }}/></>;
  const heading=<div className="section-heading" key={tab}>
    <SectionPlate path={paths[tab]}/>
    <div>
      <small>OPENBRAND　 /　 {tab===1?"МОНИТОРИНГ":tab===14?"УПРАВЛЕНИЕ":tab!==0&&project?project.config.subject:"РАБОЧАЯ ОБЛАСТЬ"}</small>
      <h1>{sections[tab]}</h1>
    </div>
  </div>;
  if(requested!==null&&project&&String(project.id)!==requested){
    const target=list.find(p=>String(p.id)===requested);
    return <>
      {notifications}
      {heading}
      {busy?<p role="status">Загрузка проекта…</p>:!target?<p role="alert">Проект недоступен.</p>:
        dirty||file?<p role="alert">Сохраните изменения перед сменой проекта.</p>:
        <button className="primary" onClick={()=>run(()=>open(target.id,-1))}>Открыть проект «{target.subject}»</button>}
      {error&&<p role="alert">{error}</p>}
      <button onClick={()=>go(0)}>Проекты</button>
    </>;
  }
  if(tab===15)return <AccountProfile key={user.id} api={api} name={user.name} email={user.email} uid={user.id}/>;
  if(!project&&![0,2,6,14].includes(tab))return <>
    {notifications}
    {heading}
    <section className="choose-project">
      <p role={error?"alert":"status"}>{busy?"Загрузка…":error||"Выберите проект, чтобы открыть раздел."}</p>
      {!busy&&<button className="primary" onClick={()=>go(0)}>Проекты <ArrowRight size={17} aria-hidden="true"/></button>}
    </section>
  </>;
  return (
    <>
          {notifications}
          {heading}
          {tab===0&&list.length>0&&<MonitoringCenter uid={user.id} api={api} visit={(id,url)=>{
            const draft=project?dirty:JSON.stringify(config)!==JSON.stringify(empty);
            if(busy||((draft||file)&&id!==project?.id)){
              window.open(url,"_blank","noopener");
              return;
            }
            void run(async()=>{
              if(id!==project?.id)await open(id,-1);
              navigate(url);
            });
          }}/>}
        <div className="ob ob-line project-tools" data-portfolio={tab===0||undefined}>
          {project && tab!==0 && tab!==14 && (
            <span className="monitor-status" data-live={!!project.active}>
              {project.active?<Radio size={16}/>:<Pause size={15}/>}
              {project.active ? "Мониторинг включён" : "На паузе"}
              <span>Версия {project.version}</span>
            </span>
          )}
          {tab === 0 && list.length>0 && <>
            <div className="project-counts" role="group" aria-label="Статус мониторинга">
              {([["all","Все",matches.length],["active","Активные",activeCount],["paused","На паузе",matches.length-activeCount]] as const)
                .map(([value,label,count])=><button type="button" key={value} aria-pressed={projectStatus===value}
                  onClick={()=>setProjectStatus(value)}>{label} <span>{count}</span></button>)}
            </div>
            <div className="portfolio-view" role="group" aria-label="Вид проектов">
              <button type="button" aria-label="Плитка" title="Плитка" aria-pressed={projectView==="grid"} onClick={()=>setProjectView("grid")}><LayoutGrid size={18}/></button>
              <button type="button" aria-label="Список" title="Список" aria-pressed={projectView==="list"} onClick={()=>setProjectView("list")}><List size={19}/></button>
            </div>
            {list.length>=4&&<input type="search" aria-label="Найти проект" placeholder="Найти проект" value={projectFilter}
              onChange={event=>setProjectFilter(event.target.value)} />}
            {writable && (
            <button
              className="ob-primary"
              disabled={busy}
              onClick={createProject}
            >
              <Plus size={17} /> Новый проект
            </button>
          )}</>}
          {project && !edit && tab !== 0 && tab!==14 && (
            <button
              disabled={busy}
              onClick={() => run(async()=>{
                if(tab===8)await cache.invalidateQueries({queryKey:["incidents",project.id]});
                if(tab===3||tab===8)return cache.invalidateQueries({queryKey:["feed",path]});
                if(tab===1){
                  // Refresh counts without replacing the strategy behind an unsaved draft.
                  const totals=await api(`${path}/overview`);
                  setProject(current=>current?.id===project.id?{...current,totals}:current);
                  await Promise.all(["overview","company-profile"].map(key=>
                    cache.invalidateQueries({queryKey:[key,project.id]})));
                  return;
                }
                if((dirty||file)&&!window.confirm("Обновить проект? Несохранённые изменения и выбранный файл будут сброшены."))return;
                await open(project.id,tab);
              })}
            >
              <RefreshCw size={15} className={busy?"refreshing":undefined} aria-hidden="true"/> Обновить
            </button>
          )}
        </div>
        {busy && <p role="status">Обработка…</p>}
        {error && <p role="alert">{error}</p>}
        {project&&tab===1&&<>
          <ProjectAudit key={`${path}:${project.version}`} api={api} project={project.id}
            version={project.version} subject={project.config.subject}/>
          <CompanyProfile key={`${project.id}:${project.version}`} project={project} api={api}
            summary={config=><ProfileSummary config={config}/>}/>
          {overview(project)}
        </>}
      <div className="ob ob-main">
        {tab===4&&project&&<fieldset className="monitor-setup" disabled={busy}>
          <SourceHealth key={`${path}:${project.version}`} project={project.id} version={project.version} api={api}
            sources={config.sources} add={canEditProject?source=>change({sources:[...sources,source]}):undefined}/>
        </fieldset>}
        <fieldset disabled={busy||(edit&&tab!==9&&tab!==5&&!canConfigure)} className={[2,4,5,6,12,13].includes(tab)?"monitor-setup":[7,9,10,11].includes(tab)?"insight-desk":undefined}>
          {edit&&tab!==9&&!canConfigure&&<p className="setup-help">Только просмотр. Настройки меняет владелец проекта.</p>}
          {[2,6,12].includes(tab)&&canConfigure&&
            <div className="setup-path" role="group" aria-label="Этапы мониторинга">
              {[[2,"Объект"],[6,"Стратегия"],[12,"Проверка и запуск"]].map(([step,title],i)=>
                <button key={step} type="button" aria-current={tab===step?"step":undefined}
                  disabled={step===12&&!project} onClick={()=>go(Number(step))}>
                  <span aria-hidden="true">0{i+1}</span>{title}
                </button>)}
            </div>}
          {tab===0&&!list.length&&!busy&&!error&&<>
            <section className="first-project">
              <div>
                <small>ПЕРВЫЙ ПРОЕКТ</small>
                <h2>За чем вы хотите следить?</h2>
                <p>{writable?"Укажите компанию, продукт или тему. Вы сможете проверить источники и увидеть первые публикации до запуска мониторинга.":"Для создания проектов нужна роль аналитика."}</p>
                {writable&&<button onClick={createProject}><Plus size={17}/> Новый проект</button>}
              </div>
              <ProjectFolder />
            </section>
            <section className="onboarding-cards">
              <div><Radar/><h3>Профиль компании</h3><p>Уточните регион, варианты названия, бренды и продукты. Сверьте найденные сведения с источниками.</p></div>
              <div><SlidersHorizontal/><h3>Сбор публикаций</h3><p>Проверьте запросы и источники. Запустите пробный сбор, а затем настройте расписание.</p></div>
              <div><Newspaper/><h3>События и отчёты</h3><p>Следите за новостями, обсуждениями и действиями конкурентов. Проверяйте выводы по публикациям.</p></div>
            </section>
          </>}
          {tab===0&&list.length>0&&!filteredProjects.length&&<div className="ob-card">
            <p role="status">{!matches.length?"Проектов с таким названием нет. Попробуйте часть названия.":
              projectStatus==="active"?"Среди выбранных проектов нет активных.":"Среди выбранных проектов нет проектов на паузе."}</p>
            <button onClick={()=>{setProjectFilter("");setProjectStatus("all")}}>{projectStatus==="all"?"Сбросить поиск":"Сбросить фильтры"}</button>
          </div>}
          {tab===0&&filteredProjects.length>0&&<div className="project-grid" data-view={projectView}>
            {filteredProjects.map(p=><button key={p.id} data-live={!!p.active} className="project-cover" onClick={()=>run(()=>open(p.id))}>
              <span className="monitor-status" data-live={!!p.active}>{p.active?"Активен":"На паузе"}</span>
              <ProjectFolder />
              <strong>{p.subject}</strong>
              <span className="folder-totals">Упоминания: {p.mentions} · Источники: {p.sources}</span>
              <span className="folder-run">{p.last_run?`Последний запуск · ${date(p.last_run)}`:"Сбор ещё не запускался"}</span>
            </button>)}
          </div>}
          {edit && (
            <>
              {[2, 6].includes(tab) && (
                <>
                  {report && config.mode!=="Manual" && <ResearchSummary report={report} config={config}
                    add={name=>change({competitors:[...(config.competitors||[]),name]})}/>}
                  {report&&tab===6&&config.mode!=="Manual"&&canConfigure&&
                    <button type="button" onClick={()=>{
                      const target=document.getElementById("source-settings");
                      target?.focus({preventScroll:true});
                      target?.scrollIntoView({block:"start"});
                    }}>К проверке источников{report.source_candidates?.length?` · Найдено ещё: ${report.source_candidates.length}`:""}</button>}
                  <div className="ob-card object-editor">
                    <div className="object-layout">
                    <div>
                    <h2>{project?"Объект наблюдения":"Что отслеживать?"}</h2>
                    <div className="ob-fields setup-subject">
                      <label>
                        Компания или тема
                        <input
                          placeholder="Например, Вектор 42"
                          aria-describedby="subject-help"
                          value={config.subject}
                          onChange={(e) => {
                            setChoices([]);
                            setReport(null);
                            change({
                              subject: e.target.value,
                              entity: "",
                              facts: [],
                            });
                          }}
                        />
                      </label>
                      <p className="setup-help" id="subject-help">Укажите компанию, продукт, конкурента или тему.</p>
                      {select("mode", "Режим", [
                        "Hybrid",
                        "Automatic",
                        "Manual",
                      ])}
                      {tab === 2 &&
                        select("provider", "Стратегия и аналитик", [
                          "rules",
                          "corporate",
                        ])}
                      {field("goals")}
                    </div>
                    </div>
                    <section className="object-snapshot" aria-label="Сводка настроек">
                      <div><Radio size={18} aria-hidden="true"/>{!project?"Новый проект":dirty?"Несохранённые изменения":`Версия ${project.version}`}</div>
                      <h3>{config.subject.trim()||"Объект не указан"}</h3>
                      <dl>
                        <div><dt>Запросы</dt><dd>{(config.queries||[]).filter((q:string)=>q.trim()).length}</dd></div>
                        <div><dt>Источники</dt><dd>{sources.length}</dd></div>
                        <div><dt>Конкуренты</dt><dd>{(config.competitors||[]).filter((c:string)=>c.trim()).length}</dd></div>
                      </dl>
                    </section>
                    </div>
                    {config.provider==="corporate"&&config.mode!=="Manual"&&<p className="setup-help">
                      При подготовке стратегии корпоративному AI передаются название объекта, цели, ключевые слова, продукты, регионы и языки.
                    </p>}
                    {config.mode !== "Manual" && <>
                      <p className="setup-help" id="research-help">
                        {config.mode==="Automatic"?"Если в Wikidata найдётся единственное точное совпадение, OpenBrand выберет его автоматически.":"OpenBrand отправит название в Wikidata и предложит выбрать подходящее совпадение."}
                        {" "}Сбор публикаций не запустится.
                      </p>
                      <button
                        className="ob-primary"
                        aria-describedby="research-help"
                        disabled={!config.subject.trim()}
                        onClick={() => research()}
                      >
                        {busy?"Подготовка…":config.mode === "Automatic"
                          ? "Подготовить автоматически"
                          : "Исследовать объект и подготовить стратегию"}
                        <ArrowRight size={17} aria-hidden="true"/>
                      </button>
                    </>}
                    {config.mode!=="Manual" && choices.length > 0 && <h3>Выберите нужный объект Wikidata</h3>}
                    {config.mode!=="Manual" && choices.map((c) => (
                      <button
                        className="ob-row"
                        key={c.id}
                        onClick={() => research(c.id)}
                      >
                        {c.name} · {c.description} · {c.id}
                        {c.context?.length>0 && <span>Совпадает: {c.context.join(", ")}</span>}
                      </button>
                    ))}
                    {config.facts?.length > 0 ? (
                      <details open>
                        <summary>Профиль · {config.entity}</summary>
                        <ProfileFacts facts={config.facts}/>
                      </details>
                    ) : config.mode==="Manual"&&<p className="setup-help">В ручном режиме заполните профиль ниже, затем задайте запросы и источники на этапе «Стратегия».</p>}
                  </div>
                  <div className="ob-card object-rules">
                    <h2>Профиль и правила</h2>
                    <p className="setup-help">Уточните объект вручную или дополните найденные сведения. По одному значению в строке.</p>
                    {[
                      ["Названия и продукты","aliases","brands","products"],
                      ["Контекст","competitors","regions","languages"],
                      ["Отбор публикаций","categories","keywords","exclude"],
                    ].map(([title,...keys])=><section className="object-rule-group" key={title}>
                      <h3>{title}</h3>
                      <div className="ob-fields">{keys.map(field)}</div>
                    </section>)}
                    {config.mode !== "Manual" && (
                      <button
                        disabled={!config.subject.trim()}
                        onClick={() =>
                          run(async () => {
                            setConfig(await api("openbrand/strategy", config));
                            go(6);
                          })
                        }
                      >
                        Сформировать стратегию
                      </button>
                    )}
                  </div>
                </>
              )}
              {tab===5&&project&&<QualityDesk api={api} key={`${project.id}:${project.version}`}
                project={project.id} version={project.version} draft={config.exclude??[]}
                add={canEditProject?term=>change({exclude:[...(config.exclude??[]),term]}):undefined}/>}
              {tab===5&&project&&canEditProject&&<StrategyPlan key={`${path}:${project.version}`}
                api={api} path={path} version={project.version} blocked={dirty||!!file}
                apply={approval=>void run(async()=>{
                  await api(`${path}/optimization/apply`,approval);
                  await open(project.id,5);
                  await refresh();
                })}
                restore={()=>command("rollback",{revision:project.version-1})}/>}
              {[5, 6].includes(tab) && (
                <section className="ob-card query-editor">
                  <h2>Условия отбора <small>{(config.queries||[]).filter((q:string)=>q.trim()).length} / 60</small></h2>
                  <p className="setup-help">Один запрос на строку, до 180 символов. В тексте должны встретиться все слова хотя бы одного запроса. Пустые строки не учитываются.</p>
                  {field("queries")}
                  {tab===5&&<>
                    {field("exclude")}
                    <p className="setup-help">По одному исключению в строке. Перед сохранением проверьте правило на примере текста. Новая версия приостановит мониторинг.</p>
                  </>}
                </section>
              )}
              {canConfigure&&[2,5,6].includes(tab)&&<RulePreview key={project?.id??"new"} api={api} config={config}/>}
              {[4, 6].includes(tab) && sourceEditor}
              {[6, 13].includes(tab) && settings}
              {tab===9&&project&&<VoiceDesk key={`${project.id}:${project.version}`} project={project.id} version={project.version}
                others={list.filter(p=>p.id!==project.id).map(({id,subject})=>({id,subject}))} api={api} draft={config.competitors||[]}
                add={canEditProject?name=>change({competitors:[...(config.competitors||[]),name]}):undefined}/>}
              {tab===9&&project&&<section className="ob-card competitor-editor">
                <h2>Список для мониторинга</h2>
                {canEditProject?<>{field("competitors")}
                  <p>По одному названию в строке. Сохранение создаст новую версию и приостановит мониторинг.</p>
                </>:<p>{project.config.competitors?.join(" · ")||"Конкуренты не указаны."}</p>}
                <p>В ленте ниже — публикации, отмеченные при сборе. Изменения списка не пересчитывают архив.</p>
              </section>}
              {canConfigure && (
                <div className="ob-line setup-actions">
                  {tab===2&&<button type="button" onClick={()=>go(6)}>Настроить стратегию и источники <ArrowRight size={16} aria-hidden="true"/></button>}
                  {!project&&<p>После создания проекта можно провести пробный сбор. Мониторинг не включится автоматически.</p>}
                  <button
                    className="ob-primary"
                    disabled={!dirty || !config.subject.trim()}
                    onClick={() => {
                      if (project) command("save", { config }, 12);
                      else
                        run(async () => {
                          const p = await api(base, config);
                          await open(p.id, 12);
                          await refresh();
                        });
                    }}
                  >
                    {project?<Save size={16} aria-hidden="true"/>:<Plus size={16} aria-hidden="true"/>}
                    {project
                      ? "Сохранить версию и приостановить"
                      : "Создать проект"}
                  </button>
                  {project && (
                    <button onClick={() => go(12)}>К пробному сбору</button>
                  )}
                </div>
              )}
              {tab === 13 && project && canEditProject && (
                <section className="ob-card remove-project">
                <h2>Удаление проекта</h2>
                <p>Будут удалены все версии стратегии и публикации проекта «{project.config.subject}».</p>
                <button
                  onClick={() =>
                    confirm(
                      "Удалить проект со всеми версиями и публикациями?",
                    ) && command("delete")
                  }
                >
                  <Trash2 size={16} aria-hidden="true"/> Удалить проект
                </button>
                </section>
              )}
            </>
          )}
          {project && [7, 11].includes(tab) && (
            <InsightMetrics stats={stats} projectId={project.id} analytics={tab===7}/>
          )}
          {project&&tab===7&&<RiskDesk key={`${project.id}:${project.version}`} project={project.id} version={project.version} api={api}/>}
          {access&&tab===8&&<Incidents a={access} key={`${access.project}:${access.version}`}/>}
          {access&&[3,8,9].includes(tab)&&<ProjectFeed key={`${access.project}:${access.version}:${tab}`} path={path} tab={tab} api={api} version={access.version} access={access}/>}
          {project && tab === 12 && (
            <div className="ob-card run-console">
              <h2>Проверка версии {project.version}</h2>
              <p className="run-settings">Интервал: {project.config.interval} мин · До {project.config.budget} записей за запуск</p>
              {!canRun&&<p className="setup-help">Только просмотр. Управление сбором доступно владельцу и оператору с правом записи.</p>}
              {!project.config.sources.length&&<>
                <p>Для сбора укажите источник в стратегии.</p>
                {canConfigure&&<button onClick={()=>go(6)}>Настроить источники</button>}
              </>}
              {dirty && <p>Несохранённые изменения в пробу не входят.</p>}
              {canRun&&project.config.sources.some((s: Row) => s.kind === "file") && (
                <label>
                  JSON · массив записей с полем body, до 250 КБ
                  <input
                    ref={fileInput}
                    type="file"
                    accept=".json"
                    onChange={(e) => {
                      const input=e.currentTarget;
                      const f = input.files?.[0];
                      setFile(null);
                      if (f){
                        returnFileFocus.current=document.activeElement===input;
                        run(async () => {
                          try{
                            if (f.size > 250000)throw Error("Файл больше 250 КБ");
                            const data=await f.text();
                            if(!data)throw Error("Файл пуст");
                            setFile({name:f.name,data});
                          }catch(error){
                            input.value="";
                            throw error;
                          }
                        });
                      }
                    }}
                  />
                  {file && `Файл прочитан: ${file.name}`}
                </label>
              )}
              {canRun&&project.config.sources.length>0&&<p className="setup-help">
                Пробный сбор не добавляет публикации в ленту.
                {project.config.sources.some((s:Row)=>s.kind==="file")&&" Для добавления записей из файла выберите «Импортировать»."}
              </p>}
              {canRun&&<button className="ob-primary"
                disabled={dirty}
                onClick={() => command("test", { data: file?.data??"" })}
              >
                <FlaskConical size={17} aria-hidden="true"/> Тестовый сбор
              </button>}
              {canRun&&file && (
                <button onClick={() => command("import", { data: file.data })}>
                  <FileUp size={17} aria-hidden="true"/> Импортировать
                </button>
              )}
              {canRun&&project.active && (
                <button onClick={() => command("pause")}>Приостановить</button>
              )}
              {project.active && <p>Следующий сбор: {date(project.due)}</p>}
            </div>
          )}
          {project && [4, 5, 7, 12].includes(tab) && (
            <div className="ob-card collection-result">
              <h2>{latest?.trial ? "Пробный сбор" : "Последний сбор"}</h2>
              {!result ? (
                <p>Нет запусков этой версии.</p>
              ) : (
                <>
                  <time dateTime={latest.created}>{date(latest.created)}</time>
                  <div className="result-values">
                    <span>Проверено записей: <b>{result.total}</b></span>
                    <span>Релевантных: <b>{result.relevant} ({rate(result.relevant_rate)})</b></span>
                    <span>Дубли: <b>{rate(result.duplicate_rate)}</b></span>
                    <span>Доступность: <b>{rate(result.source_rate)}</b></span>
                  </div>
                  {result.signal?.likely_reprints>0&&<p>
                    Возможных перепечаток: <b>{result.signal.likely_reprints}</b> · Групп текстов: <b>{result.signal.distinct_texts}</b>.
                    {result.signal.reprint_driven&&" Без похожих текстов рост не достиг порога всплеска."}
                  </p>}
                  <p>
                    Время:{" "}
                    {result.elapsed_ms} мс · Задержка:{" "}
                    {result.delay_seconds ?? "—"} с
                  </p>
                  <p>
                    AI: {result.ai_calls} вызовов · Ошибки: {result.ai_errors} ·
                    Оценка по тарифу:{" "}
                    {result.cost == null ? "—" : `${result.cost} ₽`}
                  </p>
                  {result.sources.length>0&&<section className="check-rows">
                    <h3>Проверка источников · версия {latest.version}</h3>
                    {result.sources.map((s: Row, i: number) => (
                      <div key={i}>
                        <span>{s.url}</span>
                        <b>{sourceStates[s.status]??s.status}</b>
                        <span>{s.error||`Принято: ${s.accepted??"—"}`}</span>
                      </div>
                    ))}
                  </section>}
                  {result.sample.map((m: Row, i: number) => (
                    <p key={i}>
                      {m.body} · {m.sentiment}
                    </p>
                  ))}
                  {Object.keys(result.query_hits).length>0&&<section className="check-rows">
                    <h3>Совпадения по запросам · версия {latest.version}</h3>
                    {Object.entries(result.query_hits).map(([q,n])=>
                      <div key={q}><span>{q}</span><b>{String(n)}</b></div>)}
                  </section>}
                  {result.suggestions.map((v: string) => (
                    <p key={v}>{v}</p>
                  ))}
                  {tab === 12 &&
                    canRun &&
                    !project.active &&
                    latest.id === trial?.id &&
                    result.sources.some((s: Row) => s.kind !== "file") &&
                    result.sources.every(
                      (s: Row) => s.status === "verified",
                    ) && (
                      <button
                        className="ob-primary"
                        disabled={dirty}
                        onClick={() => command("start", { trial: trial.id })}
                      >
                        <Play size={16} aria-hidden="true"/> Запустить мониторинг
                      </button>
                    )}
                </>
              )}
            </div>
          )}
          {tab === 12 && project && (
            <div className="ob-card run-history">
              <h2>Журнал</h2>
              {!project.runs.length&&<p>В проекте ещё не было запусков.</p>}
              <ol>{project.runs.map((r: Row) => (
                <li key={r.id}>
                  <time dateTime={r.created}>{date(r.created)}</time>
                  <strong>{r.trial ? "Проба" : "Сбор"} · v{r.version}</strong>
                  <span>Упоминаний: {r.result.relevant}</span>
                  {r.result.sources
                    .filter((s: Row) => s.error)
                    .map((s: Row,i:number) => <small key={i}>{s.url}: {s.error}</small>)}
                </li>
              ))}</ol>
            </div>
          )}
          {tab === 6 && project && (
            <div className="ob-card revision-list">
              <h2>История версий</h2>
              {project.history.map((v: Row) => (
                <p key={v.version}>
                  v{v.version} · {v.subject} · {date(v.created)}　
                  {v.version !== project.version && (
                    <button
                      disabled={dirty||!!file}
                      onClick={() =>{
                        if(window.confirm(`Восстановить настройки версии ${v.version} в новой версии и приостановить мониторинг?`))
                          command("rollback", { revision: v.version });
                      }}
                    >
                      <RotateCcw size={16} aria-hidden="true"/> Восстановить
                    </button>
                  )}
                </p>
              ))}
            </div>
          )}
          {tab===10&&project&&<Briefing key={`${project.id}:${project.version}`} path={path} version={project.version} api={api}/>}
          {tab === 10 && (
            <section className="ob-card analyst-desk risk-desk">
              <h2>{corporate?"Тональность публикаций":"Локальная сводка по правилам"}</h2>
              {!canEditProject?<p>Запрос сводки доступен владельцу проекта с правом редактирования.</p>:<>
                {corporate?<label>Вопрос
                  <textarea disabled={busy} rows={3} maxLength={500} value={question}
                    onChange={e=>{setQuestion(e.target.value);setAnswer(null);setError("")}}/>
                </label>:<label>Задача
                  <select disabled={busy} value={question} onChange={e=>{setQuestion(e.target.value);setAnswer(null);setError("")}}>
                    <option value="">Тональность публикаций</option>
                    <option>Риски</option>
                    <option>Качество мониторинга</option>
                    <option>Совместные упоминания</option>
                  </select>
                </label>}
                <p>{corporate?"Вопрос и статистика тональности текущей версии будут отправлены корпоративному AI.":"Анализ выполняется локально, без отправки данных внешнему AI."}</p>
                <button disabled={busy} className="ob-primary" onClick={()=>{setAnswer(null);command("ask",{data:question})}}>
                  <Sparkles size={16} aria-hidden="true"/> Получить сводку
                </button>
                <div role="status">{answer&&<Answer reply={answer}/>}</div>
              </>}
            </section>
          )}
          {tab === 11 && project && <>
            <CalendarReports key={`${path}:${project.version}`} path={path} version={project.version}
              active={project.active} owner={canEditProject} api={api}/>
            <ReportShelf path={path} plain={project.config.report==="text"}/>
          </>}
          {tab === 14 && (
            <div className="ob-card access-summary">
              <h2><ShieldCheck size={20} aria-hidden="true"/> Роль: {user.role==="super"?"Суперадминистратор":"Администратор"}</h2>
              <div className="result-values">
                <span>Доступные проекты <b>{list.length}</b></span>
                <span>Активные <b>{list.filter(x=>x.active).length}</b></span>
                <span>На паузе <b>{list.filter(x=>!x.active).length}</b></span>
              </div>
              <button onClick={()=>go(0)}>К проектам <ArrowRight size={16} aria-hidden="true"/></button>
              {!user.openbrandOnly && (
                <p>
                  <a href="/admin">Управление пользователями установки</a>
                </p>
              )}
            </div>
          )}
        </fieldset>
      </div>
    </>
  );
}
