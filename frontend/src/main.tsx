import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import OpenBrand, {sections, paths} from "./OpenBrand";
import {
  BrowserRouter,
  NavLink,
  Navigate,
  useLocation,
  useNavigate,
} from "react-router-dom";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import {
  PanelLeftClose,
  LayoutDashboard,
  MessagesSquare,
  Layers3,
  Flag,
  Files,
  Users,
  History,
  LogOut,
  Settings, Moon, Sun, UserRound, ArrowRight,
  Search, X,
  Bot,
  RadioIcon,
  BookOpen,
  ChartColumn, Building2, ScanLine, Eye, EyeOff,
} from "lucide-react";
import "./style.css";
import "./tables.css";
import "./studio.css";
import "./type-motion.css";
import "./editorial.css";
import "./archive.css";
import "./workspace-design.css";
import "./monitor-design.css";
import { term } from "./presentation";
import { ProjectOverview } from "./ProjectOverview";
import WorkspaceMenu, {type Appearance} from "./WorkspaceMenu";
import SectionPicker, {filterSections} from "./SectionPicker";
import "./workspace-tree.css";
import "./portfolio.css";
import "./evidence-workspace.css";
import "./monitor-setup.css";
import "./publications.css";
import "./insights.css";
import "./section-plates.css";
import "./account.css";
import "./auth-layout.css";
import "./workspace-finish.css";
import SignalPlate from "./SignalPlate";
import PasswordMeter from "./PasswordMeter";
const qc = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
});
let csrf = "";
type Row = Record<string, any>;

async function api(path: string, body?: unknown, raw = false): Promise<any> {
  const res = await fetch("/api/v1/" + path, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      "X-CSRF-Token": csrf,
      "Content-Type": raw ? "application/octet-stream" : "application/json",
    },
    body:
      body === undefined
        ? undefined
        : raw
          ? (body as File)
          : JSON.stringify(body),
  }).catch(()=>{throw Error("Не удалось связаться с сервером. Проверьте подключение и повторите запрос.")});
  if (!res.ok) {
    if (res.status === 401 && csrf && !path.startsWith("auth/")) {
      csrf = "";
      qc.clear();
      location.replace("/login");
      throw Error("Сеанс завершён. Войдите снова.");
    }
    const d = await res.json().catch(() => ({}));
    throw Error(
      typeof d.detail === "string"
        ? d.detail
        : `Ошибка запроса (${res.status})`,
    );
  }
  return res.json();
}
const labels: Record<string, string> = {
  UNKNOWN: "Не определена",
  NEGATIVE: "Негативная",
  NEUTRAL: "Нейтральная",
  POSITIVE: "Положительная",
  MIXED: "Смешанная",
};
const icons = [Layers3,LayoutDashboard,ScanLine,MessagesSquare,RadioIcon,Search,BookOpen,
  ChartColumn,Flag,Building2,Bot,Files,History,Settings,Users,UserRound];
const entries = paths.map((path,i)=>[path,sections[i],icons[i]] as const);
const navSections:Record<string,string>={"/projects":"Мониторинг","/sources":"Сбор данных",
  "/analytics":"Анализ и отчёты","/runs":"Управление","/profile":"Личное"};
function canOpen(path:string,u:Row){
  return path!=="/admin" || ["admin","super"].includes(u.role);
}
function Brand() {
  return (
    <div className="brand corporate-brand" role="img" aria-label="OpenBrand">
      <img className="brand-symbol" src="/app/dish.svg" alt="" width="42" height="42" />
      <strong className="brand-full">OpenBrand</strong>
    </div>
  );
}

function Field({
  name,
  label,
  opts,
  type = "text",
  value,
}: {
  name: string;
  label: string;
  opts?: string[];
  type?: string;
  value?: string;
}) {
  return (
    <label>
      {label}
      {opts ? (
        <select name={name} defaultValue={value}>
          {opts.map((o) => (
            <option key={o} value={o}>{term(o)}</option>
          ))}
        </select>
      ) : (
        <input
          name={name}
          type={type}
          defaultValue={value}
          required
          minLength={type === "password" ? 14 : 1}
          maxLength={type === "password" ? 128 : type === "email" ? 254 : undefined}
          pattern={type === "text" ? ".*\\S.*" : undefined}
        />
      )}
    </label>
  );
}

function Form({
  children,
  run,
  submit,
  confirmation,
}: {
  children: React.ReactNode;
  run: (f: FormData) => Promise<unknown>;
  submit: React.ReactNode;
  confirmation?: string;
}) {
  const pending = useRef(false);
  const [msg, set] = useState(""),
    [busy, b] = useState(false), [failed,setFailed]=useState(false);
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (pending.current) return;
        const form = e.currentTarget;
        const f = new FormData(form);
        const file = f.get("file");
        if (file instanceof File && (!file.size || file.size > 2_000_000)) {
          setFailed(true);
          set("Выберите непустой файл размером до 2 МБ.");
          return;
        }
        if (confirmation && !window.confirm(confirmation)) return;
        pending.current = true;
        set("");
        setFailed(false);
        b(true);
        try {
          const out = await run(f);
          form.querySelectorAll<HTMLInputElement>('input[type="password"],input[type="file"]').forEach(input=>{input.value=""});
          set(typeof out === "string" ? out : "Готово");
          await qc.invalidateQueries();
        } catch (err) {
          setFailed(true);
          set(String((err as Error).message));
        } finally {
          pending.current = false;
          b(false);
        }
      }}
    >
      {children}
      <button className="primary" disabled={busy}>
        {busy ? "Выполняется…" : submit}
      </button>
      {msg && <output role={failed?"alert":"status"}>{msg}</output>}
    </form>
  );
}

function AuthLayout({children,dark,toggle,screen}:{
  children:React.ReactNode;dark:boolean;toggle:()=>void;screen:string;
}){
  return <div className="login auth-layout">
    <button className="login-theme" type="button" aria-label="Сменить тему" onClick={toggle}>
      {dark?<Sun size={18}/>:<Moon size={18}/>}
    </button>
    <div className="auth-cover">
      <div className="brand-home"><Brand/></div>
      <SignalPlate/>
    </div>
    <section key={screen} className="entry account-entry">{children}</section>
  </div>;
}

function Login({dark,toggle}:{dark:boolean;toggle:()=>void}) {
  const [mismatch,setMismatch]=useState(false);
  const repeat=useRef<HTMLInputElement>(null);
  function checkRepeat(){
    const input=repeat.current;
    const password=input?.form?.elements.namedItem("password");
    if(input&&password instanceof HTMLInputElement)setMismatch(!!input.value&&input.value!==password.value);
  }
  const [first,setFirst]=useState<{email:string,password:string,remember_me:boolean}|null>(null);
  const [backup,setBackup]=useState(false);
  const [recovered,setRecovered]=useState(false);
  const nav = useNavigate();
  const {pathname}=useLocation();
  const action=pathname==="/register"?"register":pathname==="/reset"?"reset":"login";
  const login=action==="login";
  const registering=action==="register";
  const [localStep,setLocalStep]=useState(false);
  const [email,setEmail]=useState("");
  const [sent,setSent]=useState(false);
  const [reveal,setReveal]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const options=useQuery({queryKey:["account-options"],queryFn:()=>api("openbrand/account/options")});
  const codes=options.data?.email_codes;
  const reset=action==="reset";
  const canBackup=options.data?.recovery_code;
  const useBackup=reset&&canBackup&&(!codes||backup);
  const allowed=login||(reset?codes||canBackup:options.data?.registration);
  const needCode=!login&&!useBackup&&codes&&!sent;
  const addressStep=registering&&(codes?!sent:!localStep);
  const showPassword=!addressStep&&!needCode;
  useEffect(()=>setMismatch(false),[action,useBackup,showPassword]);
  useEffect(()=>{setSent(false);setLocalStep(false);setBackup(false);setReveal(false);setError("");if(!login)setRecovered(false)},[pathname]);
  function editAddress(){
    setLocalStep(false);setSent(false);setReveal(false);setError("");
  }
  async function submit(event:React.FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(busy||!allowed)return;
    const form=new FormData(event.currentTarget);
    setBusy(true);setError("");
    try {
      if(needCode){
        await api("openbrand/account/code",{email,action});
        setSent(true);
        return;
      }
      if(addressStep){
        setLocalStep(true);
        return;
      }
      const password=String(form.get("password"));
      if(!login){
        if(!password.trim()||Array.from(password).length<14)throw Error("Введите пароль от 14 символов, не только пробелы.");
        if(password!==form.get("repeat")){
          setMismatch(true);
          repeat.current?.focus();
          return;
        }
      }
      if(useBackup){
        await api("openbrand/account/recovery/reset",{email,code:String(form.get("backup")).trim(),new_password:password});
        setRecovered(true);
        nav("/login",{replace:true});
        return;
      }
      const remember_me=form.has("remember_me");
      const result=login?await api("auth/login",{email,password,remember_me}):
        await api("openbrand/account",{action,email,password,code:form.get("code")||""});
      if(result.password_change_required){setFirst({email,password,remember_me});return}
      nav("/projects",{replace:true});
      await qc.invalidateQueries({queryKey:["me"]});
    }catch(e){setError((e as Error).message)}
    finally{setBusy(false)}
  }
  if(first)return <AuthLayout dark={dark} toggle={toggle} screen="first">
    <h1>Установите личный пароль</h1>
    <p>Первый вход для {first.email}. Временный пароль перестанет действовать после замены.</p>
    <Form key="first-login" submit={<>Сохранить пароль и войти<ArrowRight size={18} aria-hidden="true"/></>} run={async f=>{
      if(f.get("new_password")!==f.get("repeat"))throw Error("Пароли не совпадают");
      await api("auth/first-login",{...first,new_password:f.get("new_password")});
      setFirst(null);await qc.invalidateQueries({queryKey:["me"]});nav("/projects",{replace:true});
    }}>
      <label>Новый пароль (от 14 символов)<input required autoComplete="new-password" type="password" name="new_password" minLength={14} maxLength={128}/></label>
      <label>Повторите пароль<input required autoComplete="new-password" type="password" name="repeat" minLength={14} maxLength={128}/></label>
    </Form><button className="text-link" onClick={()=>setFirst(null)}>Вернуться ко входу</button></AuthLayout>;
  return (
    <AuthLayout dark={dark} toggle={toggle} screen={`${action}:${showPassword}:${!!useBackup}`}>
        {registering&&allowed&&<div className="signup-progress" aria-live="polite">
          <span>Шаг {addressStep?"1":"2"} из 2</span>
          <i aria-hidden="true"/><i aria-hidden="true" className={addressStep?"pending":""}/>
        </div>}
        <h1>{sent?"Проверьте почту":reset?"Восстановить доступ":login?"Вход":addressStep?"Регистрация":"Придумайте пароль"}</h1>
        {login&&!recovered&&<p>Введите почту и пароль для входа в OpenBrand.</p>}
        {registering&&allowed&&addressStep&&!codes&&<p>Укажите почту для входа в OpenBrand.</p>}
        {login&&recovered&&<p role="status">Пароль изменён. Войдите с новым паролем.</p>}
        {reset&&codes&&canBackup&&<div className="auth-tabs" role="group" aria-label="Способ восстановления">
          {[false,true].map(value=><button type="button" key={String(value)} aria-pressed={useBackup===value} disabled={busy}
            onClick={()=>{if(value!==useBackup){setBackup(value);setSent(false);setError("");setReveal(false)}}}>
            {value?"Резервный код":"По почте"}
          </button>)}
        </div>}
        {reset&&options.isSuccess&&!codes&&<p>Восстановление по почте не настроено.</p>}
        {useBackup?<p>Введите одноразовый код из раздела «Мой профиль».</p>:
          !login&&allowed&&codes&&<p>{sent?"Введите код из письма и задайте пароль. Код действует 10 минут.":reset?"Если адрес подтверждён, на него придёт код восстановления.":"На этот адрес придёт код подтверждения."}</p>}
        {allowed?<form key={`${action}:${!!useBackup}:${addressStep}`} onSubmit={submit} onInput={()=>{if(error)setError("");if(mismatch)checkRepeat();setRecovered(false)}}>
          {registering&&!addressStep?<div className="signup-address">
            <input type="hidden" name="email" autoComplete="username" value={email}/>
            <span>{email}</span>
            <button type="button" className="text-link" disabled={busy} onClick={editAddress}>
              {sent?"Изменить адрес или запросить код повторно":"Изменить"}
            </button>
          </div>:<label>Электронная почта
            <input type="email" name="email" placeholder="name@example.com" autoFocus={registering} autoComplete="username" autoCapitalize="none" spellCheck={false}
              maxLength={254} required readOnly={sent||busy} value={email} onChange={e=>setEmail(e.target.value)}/>
          </label>}
          {useBackup&&<label>Резервный код
            <input type="password" autoComplete="off" name="backup" required pattern="[A-Za-z0-9_\-]{43}" title="43 символа: латинские буквы, цифры, дефис или подчёркивание" placeholder="43 символа" readOnly={busy}/>
          </label>}
          {sent&&!useBackup&&<>
            {!registering&&<button type="button" className="text-link" disabled={busy} onClick={editAddress}>Изменить адрес или запросить код повторно</button>}
            <label>Код из письма<input name="code" autoFocus autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{8}" placeholder="8 цифр" required maxLength={8}/></label>
          </>}
          {showPassword&&<div className="password-field">
            <label htmlFor="account-password">{reset?"Новый пароль":"Пароль"}
              {!login&&<small id="password-hint" className="password-hint">От 14 до 128 символов</small>}
            </label>
            <div><input id="account-password" name="password" type={reveal?"text":"password"}
              required autoFocus={registering&&!sent} minLength={login?undefined:14} maxLength={128}
              aria-describedby={login?undefined:"password-hint"} readOnly={busy}
              autoComplete={login?"current-password":"new-password"}/>
              <button className="reveal-password" type="button" aria-label={reveal?"Скрыть пароль":"Показать пароль"}
                title={reveal?"Скрыть пароль":"Показать пароль"} onClick={()=>setReveal(!reveal)}>
                {reveal?<EyeOff size={19} aria-hidden="true"/>:<Eye size={19} aria-hidden="true"/>}
              </button></div>
          </div>}
          {!login&&showPassword&&<>
            <PasswordMeter name="password"/>
            <div className="repeat-field">
              <label htmlFor="account-repeat">Повторите пароль</label>
              <input ref={repeat} id="account-repeat" name="repeat" type="password" required maxLength={128}
                onBlur={checkRepeat} aria-invalid={mismatch} aria-describedby={mismatch?"repeat-error":undefined}
                autoComplete="new-password" readOnly={busy}/>
              <div className="repeat-feedback">
                {mismatch&&<span id="repeat-error" role="alert">Пароли не совпадают</span>}
              </div>
            </div>
          </>}
          {login&&<div className="login-extras">
            <label><input name="remember_me" type="checkbox" disabled={busy}/>Запомнить меня на 8 ч</label>
            <button className="text-link forgot-link" type="button" disabled={busy} onClick={()=>nav("/reset")}>Забыли пароль?</button>
          </div>}
          {error&&<p role="alert">{error}</p>}
          <button className="primary" disabled={busy}>
            {busy?(login?"Входим…":"Подождите…"):login?"Войти":useBackup?"Сохранить новый пароль":needCode?"Получить код":addressStep?"Продолжить":registering?"Создать аккаунт":"Подтвердить"}
            {!busy&&<ArrowRight size={18} aria-hidden="true"/>}
          </button>
        </form>:options.isLoading?<p>Загрузка…</p>:!reset&&<p>Этот способ входа недоступен.</p>}
        {!reset&&options.data?.registration&&<div className="auth-switch">
          {login?"Нет аккаунта?":"Уже есть аккаунт?"}{" "}
          <button type="button" className="text-link" disabled={busy} onClick={()=>nav(login?"/register":"/login")}>
            {login?"Регистрация":"Войти"}
          </button>
        </div>}
        {reset&&options.isSuccess&&<p className="reset-help">{canBackup&&!codes?"Нет резервного кода?":"Не удаётся войти?"} Обратитесь к администратору OpenBrand. Никому не сообщайте пароль и коды.</p>}
        {options.isError&&<><p role="alert">Не удалось загрузить способы входа и восстановления.</p>
          <button className="text-link" disabled={options.isFetching} onClick={()=>options.refetch()}>Повторить подключение</button></>}
        {!login&&(action==="reset"||!options.data?.registration)&&<button type="button" className="text-link" disabled={busy} onClick={()=>nav("/login")}>Вернуться ко входу</button>}
    </AuthLayout>
  );
}

function Chart({
  points:days,
  click,
  dark,
}: {
  points: Row[];
  click: (v: string) => void;
  dark: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // One non-interactive break per gap; missing dates are not zero counts.
  const points=useMemo(()=>days.flatMap((day,i)=>
    i&&Date.parse(day.label)-Date.parse(days[i-1].label)>86400000
      ?[{label:"",value:null,negative:null,positive:null},day]:[day]),[days]);
  const {data:echarts,error}=useQuery({queryKey:["chartEngine"],queryFn:()=>import("./chartEngine"),staleTime:Infinity});
  const instance = useRef<ReturnType<typeof import("./chartEngine").init> | null>(null);
  const latest = useRef({points,click});
  useLayoutEffect(()=>{latest.current={points,click}},[points,click]);
  useEffect(() => {
    if (!ref.current || !echarts) return;
    const c = echarts.init(ref.current);
    instance.current = c;
    c.getZr().on("click", e=>{
      if(!c.containPixel({gridIndex:0},[e.offsetX,e.offsetY]))return;
      const index=Math.round(Number(c.convertFromPixel({xAxisIndex:0},e.offsetX)));
      const {points,click}=latest.current;
      if(points[index]?.label)click(points[index].label);
    });
    const ro = new ResizeObserver(() => c.resize());
    ro.observe(ref.current);
    void document.fonts.ready.then(()=>{if(!c.isDisposed())c.resize()});
    return () => { ro.disconnect(); c.dispose(); instance.current=null; };
  }, [echarts]);
  useEffect(()=>{
    const c=instance.current;
    if(!c)return;
    const preference=matchMedia("(prefers-reduced-motion: reduce)");
    const ink=dark?"#eeefed":"#18191a";
    const accent=dark?"#9dadff":"#2447ed";
    const update=()=>{
    c.setOption({
      animation:!preference.matches, animationDuration:320, animationDurationUpdate:180,
      textStyle:{fontFamily:"Geist Mono, monospace"},
      color:[ink,dark?"#e5c4ca":"#955565",dark?"#c9d5cb":"#467363"],
      grid: { top: 15, left: 32, right: 12, bottom: 24 },
      tooltip: { trigger: "axis", renderMode: "richText" },
      xAxis: {
        type: "category",
        data: points.map((x) => x.label),
        axisLabel: { color: ink, hideOverlap: true, fontSize:11,formatter:(v:string)=>v?v.slice(8)+'.'+v.slice(5,7):"…" },
        boundaryGap:false,axisTick:{show:false},
      },
      yAxis: {
        type: "value",
        minInterval: 1,
        splitLine: { lineStyle: { color: "#8899aa33" } },
        axisLabel: { color: ink,fontSize:11 },
      },
      series: [
        {
          type: "line",name:"Всего",symbol:"rect",symbolSize:6,showSymbol:points.length<10||points.length!==days.length,
          data: points.map((x) => x.value),
          lineStyle:{width:2.5,color:accent},itemStyle:{color:accent},areaStyle:{color:accent,opacity:.055},
        },
        ...(["negative","positive"] as const).map((k,i)=>{
          const color=i?(dark?"#98d9b8":"#337151"):(dark?"#f3a5b1":"#a43d51");
          return {type:"line",name:i?"Положительные":"Негативные",data:points.map(p=>p.label?p[k]??0:null),
            itemStyle:{color},lineStyle:{color,type:i?"dotted":"dashed"},showSymbol:false};
        }),
      ],
      dataZoom: [{ type: "inside" }],
    });
    };
    update();
    preference.addEventListener("change",update);
    return ()=>preference.removeEventListener("change",update);
  }, [points,days.length,dark,echarts]);
  if(error)return <p role="alert">Не удалось загрузить график. Обновите страницу.</p>;
  return <div className="chart" ref={ref} />;
}

function Load({ q,empty="Пока нет записей." }: { q: { isLoading: boolean; error: Error | null };empty?:string }) {
  return (
    <p role={q.error?"alert":"status"}>
      {q.isLoading
        ? "Загрузка…"
        : q.error?.message || empty}
    </p>
  );
}

function moveRailFocus(event:React.KeyboardEvent<HTMLElement>){
  if(event.altKey||event.metaKey||event.ctrlKey||event.shiftKey||event.defaultPrevented)return;
  const links=Array.from(event.currentTarget.querySelectorAll("a"));
  const current=links.findIndex(link=>link===event.target);
  if(current<0)return;
  let next:number;
  switch(event.key){
    case "ArrowDown":next=current+1;break;
    case "ArrowUp":next=current-1;break;
    case "Home":next=0;break;
    case "End":next=links.length-1;break;
    default:return;
  }
  event.preventDefault();
  const link=links[(next+links.length)%links.length];
  link.focus({preventScroll:true});
  link.scrollIntoView({block:"nearest",behavior:"instant"});
}

function RailHint({menu}: {menu: React.RefObject<HTMLElement | null>}) {
  const [hint, setHint] = useState<{label:string;top:number;left:number} | null>(null);
  useEffect(()=>{
    const rail = menu.current;
    if (!rail) return;
    let timer: number | undefined;
    let keyboardLink: Element | null=null;
    function hide() {
      window.clearTimeout(timer);
      keyboardLink=null;
      setHint(null);
    }
    function place(link:Element,label:string){
      const rect=link.getBoundingClientRect();
      setHint({label,top:rect.top+rect.height/2,left:rect.right+9});
    }
    function show(event: PointerEvent | FocusEvent) {
      if ("pointerType" in event && (event.pointerType==="touch"||keyboardLink)) return;
      const link = event.target instanceof Element ? event.target.closest("a") : null;
      const label = link?.getAttribute("aria-label");
      if (!link || !label || (event.type==="focusin" && !link.matches(":focus-visible"))) return;
      hide();
      if(event.type==="focusin"){
        keyboardLink=link;
        place(link,label);
        return;
      }
      const top=link.getBoundingClientRect().top;
      timer = window.setTimeout(()=>{
        const rect = link.getBoundingClientRect();
        if(!link.isConnected||Math.abs(rect.top-top)>1)return;
        place(link,label);
      },240);
    }
    rail.addEventListener("pointerover",show);
    rail.addEventListener("focusin",show);
    // Scrolling into view can dispatch scroll after pointerover on the new target.
    const hideVisible=()=>{
      if(keyboardLink&&document.activeElement===keyboardLink){
        const bounds=rail.getBoundingClientRect(),rect=keyboardLink.getBoundingClientRect();
        if(rect.top>=bounds.top-1&&rect.bottom<=bounds.bottom+1){
          place(keyboardLink,keyboardLink.getAttribute("aria-label")!);
          return;
        }
      }
      setHint(null);
    };
    rail.addEventListener("scroll",hideVisible);
    const leave=(event:PointerEvent)=>{
      if(keyboardLink||event.relatedTarget instanceof Element&&event.relatedTarget.closest(".rail-hint"))return;
      hide();
    };
    const dismissKey=(event:KeyboardEvent)=>{if(event.key==="Escape")hide()};
    rail.addEventListener("pointerout",leave);
    const dismiss = ["focusout","click"];
    dismiss.forEach(type=>rail.addEventListener(type,hide));
    window.addEventListener("keydown",dismissKey);
    window.addEventListener("resize",hide);
    return ()=>{
      window.clearTimeout(timer);
      rail.removeEventListener("pointerover",show);
      rail.removeEventListener("pointerout",leave);
      rail.removeEventListener("focusin",show);
      rail.removeEventListener("scroll",hideVisible);
      dismiss.forEach(type=>rail.removeEventListener(type,hide));
      window.removeEventListener("keydown",dismissKey);
      window.removeEventListener("resize",hide);
    };
  },[menu]);
  return hint && <div className="rail-hint" aria-hidden="true"
    onPointerLeave={()=>{if(!menu.current?.matches(":focus-within"))setHint(null)}}
    style={{top:hint.top,left:hint.left}}>{hint.label}</div>;
}

function App() {
  const loc = useLocation(),
    nav = useNavigate(),
    [appearance, theme] = useState<Appearance>(() => {
      const saved=localStorage.getItem("openbrand:app-theme");
      return saved==="dark" || saved==="light" ? saved : "system";
    }),
    [systemDark, setSystemDark] = useState(()=>matchMedia("(prefers-color-scheme: dark)").matches),
    [mini, collapse] = useState(localStorage.mini === "1"),
    [search, setSearch] = useState("");
  useLayoutEffect(()=>{
    setSearch(loc.pathname==="/mentions" ? new URLSearchParams(loc.search).get("q")??"" : "");
  },[loc.pathname,loc.search]);
  const dark = appearance === "system" ? systemDark : appearance === "dark";
  const searchRef = useRef<HTMLInputElement>(null);
  const menuRef=useRef<HTMLElement>(null);
  const toggleRef=useRef<HTMLButtonElement>(null);
  const [compact,setCompact]=useState(()=>matchMedia("(max-width:900px)").matches);
  const [peek,setPeek]=useState(false);
  const [railMotion,setRailMotion]=useState(false);
  const [menuQuery,setMenuQuery]=useState("");
  const [pickerPath,setPickerPath]=useState<string|null>(null);
  const expanded=compact?peek:!mini;
  const toggleLabel=expanded?"Свернуть меню":"Развернуть меню";
  useEffect(()=>{
    const media=matchMedia("(max-width:900px)");
    const sync=()=>{setRailMotion(false);setCompact(media.matches);setPeek(false)};
    media.addEventListener("change",sync);
    return ()=>media.removeEventListener("change",sync);
  },[]);
  useEffect(()=>{
    if(!peek)return;
    const escape=(e:KeyboardEvent)=>{if(e.key==="Escape"){setPeek(false);toggleRef.current?.focus()}};
    window.addEventListener("keydown",escape);
    return ()=>window.removeEventListener("keydown",escape);
  },[peek]);
  useLayoutEffect(()=>{
    setPeek(false);
    setMenuQuery("");
    // A shortcut can reopen the picker after history changes but before React commits.
    setPickerPath(path=>path===loc.pathname?path:null);
  },[loc.pathname]);
  const me = useQuery({
    queryKey: ["me"],
    queryFn: async () => {
      const res = await fetch("/api/v1/auth/me");
      if (res.status === 401) return null;
      if (!res.ok) throw Error("Сервис недоступен");
      return res.json();
    },
    retry: false,
  });
  useEffect(() => {
    const media = matchMedia("(prefers-color-scheme: dark)");
    const sync = () => setSystemDark(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    localStorage.setItem("openbrand:app-theme",appearance);
  }, [appearance, dark]);
  useEffect(() => {
    const fn = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.isComposing || document.querySelector("dialog[open]")) return;
      if (e.shiftKey) {
        if ((e.ctrlKey || e.metaKey) && e.code==="KeyK" && menuRef.current) {
          e.preventDefault();
          setPickerPath(window.location.pathname);
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.code==="KeyB" && toggleRef.current) {
        if (e.target instanceof HTMLElement && (e.target.isContentEditable || e.target.closest("input,textarea,select"))) return;
        e.preventDefault();
        if (!e.repeat) {
          toggleRef.current.focus({preventScroll:true});
          toggleRef.current.click();
        }
      }
      if ((e.ctrlKey || e.metaKey) && e.code === "KeyK" && searchRef.current) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", fn);
    return () => window.removeEventListener("keydown", fn);
  }, []);
  useLayoutEffect(()=>{
    const menu=menuRef.current;
    if(!menu) return;
    const mark=()=>{
      const selected=menu.querySelector<HTMLElement>('[aria-current="page"], .active');
      menu.style.setProperty("--pill-opacity",selected?"1":"0");
      if(selected){
        menu.style.setProperty("--pill-y",`${selected.offsetTop}px`);
        menu.style.setProperty("--pill-h",`${selected.offsetHeight}px`);
      }
    };
    mark();
    menu.querySelector<HTMLElement>(".active")?.scrollIntoView({block:"nearest"});
    const observer=new ResizeObserver(mark);observer.observe(menu);
    for(const item of menu.children) if(item.tagName==="A")observer.observe(item);
    return ()=>observer.disconnect();
  },[loc.pathname,me.data,menuQuery]);
  if (me.isLoading || me.error) return <Load q={me} />;
  if (!me.data) return <Login dark={dark} toggle={()=>theme(dark?"light":"dark")}/>;
  const u = me.data;
  csrf = u.csrf;
  const current=loc.pathname.slice(1);
  const item=entries.find(([p])=>p===loc.pathname);
  if(!item||!canOpen(loc.pathname,u))return <Navigate to="/projects" replace/>;
  const needle=expanded?menuQuery.trim():"";
  const available=entries.filter(([p])=>canOpen(p,u));
  const visible=filterSections(available,needle);
  const index = entries.findIndex(([p])=>p==="/"+current);
  const section = current==="profile" ? "Личное" : index<0 ? "Платформа" :
    entries.slice(0,index+1).reduce((label,[p])=>navSections[p]||label,"Платформа");
  return (
    <div className={"shell " + (!expanded ? "mini" : peek ? "peek" : "")} data-rail-motion={railMotion}>
      {compact&&<div aria-hidden="true" className="menu-shade" onClick={()=>{setPeek(false);toggleRef.current?.focus()}}/>}
      <aside onBlur={e=>{if(peek&&e.relatedTarget&&!e.currentTarget.contains(e.relatedTarget))setPeek(false)}}>
        <div className="rail-head">
        {expanded&&<NavLink to="/projects" className="brand-home" aria-label="Проекты OpenBrand"><Brand /></NavLink>}
        <button type="button" className={expanded?"rail-toggle":"rail-toggle brand-home"} ref={toggleRef} title={toggleLabel}
          aria-label={toggleLabel} aria-controls="workspace-menu" aria-expanded={expanded}
          aria-keyshortcuts="Meta+B Control+B"
          onClick={()=>{
            setRailMotion(true);
            if(compact)setPeek(!peek);
            else {collapse(!mini);localStorage.mini=mini?"0":"1"}
          }}>
          {expanded?<PanelLeftClose size={18} aria-hidden="true"/>:<Brand/>}
        </button>
        </div>
        <div className="rail-filter">
          <Search size={16} aria-hidden="true"/>
          {expanded?<input className="menu-search" type="search" placeholder="Найти раздел" aria-label="Найти раздел"
          value={menuQuery} onChange={e=>setMenuQuery(e.target.value)}
          onKeyDown={e=>{
            if(e.key==="Escape"&&menuQuery){e.stopPropagation();setMenuQuery("")}
            if(e.key==="ArrowDown"&&visible.length&&!e.nativeEvent.isComposing){
              e.preventDefault();
              menuRef.current?.querySelector("a")?.focus();
            }
            if(e.key==="Enter"&&visible.length){
              menuRef.current?.querySelector("a")?.click();
              setMenuQuery("");
            }
          }}/>:<button className="rail-find" type="button" aria-label="Найти раздел"
            title="Найти раздел" aria-haspopup="dialog" onClick={()=>setPickerPath(loc.pathname)}/>}
        </div>
        <nav id="workspace-menu" ref={menuRef} aria-label="Основная навигация" onKeyDown={moveRailFocus}><i aria-hidden="true" className="nav-pill"/>
          {!visible.length&&<p role="status">Раздел не найден</p>}
          {visible
            .map(([p, t, Icon]) => (<React.Fragment key={p}>
              {!needle&&navSections[p]&&<small className="nav-caption">{navSections[p]}</small>}
              <NavLink key={p} to={p} aria-label={t} onClick={()=>setPeek(false)}>
                <Icon size={18} />
                <span>{t}</span>
              </NavLink></React.Fragment>
            ))}
        </nav>
        <button className="asidefoot profile-link" aria-label="Выйти" title={u.name+" · Выйти"}
          onClick={async()=>{await api("auth/logout",{});qc.clear();location.replace("/login")}}>
          <LogOut size={18}/><span>Выйти</span>
        </button>
      </aside>
      {!expanded&&<RailHint menu={menuRef}/>}
      {pickerPath===loc.pathname&&<SectionPicker key={u.id} userId={u.id} entries={available} close={()=>setPickerPath(null)}/>}
      <section className="workspace">
        <header>
          <span className="crumb">
            {section} / <b>{current==="profile"?"Мой профиль":item?.[1] || (current==="dashboard"?"Обзор":"Не найдено")}</b>
          </span>
          <form
            className="search"
            role="search"
            aria-label="Поиск по упоминаниям"
            onKeyDown={e=>{
              if(e.key==="Escape"&&!e.nativeEvent.isComposing){
                e.preventDefault();
                if(search){setSearch("");searchRef.current?.focus()}
                else searchRef.current?.blur();
              }
            }}
            onSubmit={(e) => {
              e.preventDefault();
              searchRef.current?.blur();
              const params=new URLSearchParams(current==="mentions"?loc.search:"");
              if(current==="dashboard"){
                const project=new URLSearchParams(loc.search).get("project");
                if(project)params.set("project",project);
              }
              const term=search.trim();
              if(term)params.set("q",term);
              else params.delete("q");
              setSearch(term);
              nav({pathname:"/mentions",search:params.toString()});
            }}
          >
            <Search size={16} aria-hidden="true"/>
            <input
              ref={searchRef}
              aria-label="Глобальный поиск"
              maxLength={200}
              placeholder="Упоминания"
              enterKeyHint="search"
              aria-keyshortcuts="Meta+K Control+K"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {search&&<button type="button" aria-label="Очистить запрос" className="clear-search"
              onMouseDown={e=>e.preventDefault()}
              onClick={()=>{setSearch("");searchRef.current?.focus()}}>
              <X size={16} aria-hidden="true"/>
            </button>}
          </form>
          <button title="Сменить тему" aria-label="Сменить тему" onClick={()=>theme(dark?"light":"dark")}>
            {dark?<Sun size={16}/>:<Moon size={16}/>}
          </button>
          <WorkspaceMenu appearance={appearance} theme={theme} expanded={expanded}
            pickSection={()=>setPickerPath(window.location.pathname)}
            search={()=>searchRef.current?.focus()}
            toggleSidebar={()=>{toggleRef.current?.focus();toggleRef.current?.click()}}/>
        </header>
        <main data-section={current} className={current==="dashboard"?"dashboard-main":undefined}>
          <OpenBrand api={api} user={u} overview={project=>
            <ProjectOverview api={api} project={project} chart={(points,click)=>
              <Chart points={points} click={click} dark={dark}/>}/>}/>
        </main>
      </section>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={qc}>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </QueryClientProvider>,
);
