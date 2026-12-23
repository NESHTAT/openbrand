import {useEffect,useState,type ReactNode} from "react";
import {useQuery,useQueryClient} from "@tanstack/react-query";
import AccountSessions from "./AccountSessions";
import PasswordMeter from "./PasswordMeter";
import SignalPlate from "./SignalPlate";
import {ArrowRight,KeyRound,Monitor,ShieldCheck,UserRound} from "lucide-react";

type Props={uid:number;name:string;email:string;api:(path:string,body?:unknown)=>Promise<any>};
type Security={email_recovery:boolean;recovery_code_expires:string|null};

function AccountForm({children,submit,execute,secondary}:{
  children:ReactNode;secondary?:ReactNode;submit:string;execute:(data:FormData,button:string)=>Promise<string>;
}){
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  return <form onInput={()=>{setError("");setNotice("")}} onSubmit={async e=>{
    e.preventDefault();
    if(busy)return;
    const form=e.currentTarget;
    const button=(e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement|null;
    setBusy(true);setError("");setNotice("");
    try{
      const message=await execute(new FormData(form),button?.value??"");
      if(message){
        if(form.querySelector("input[type=password]"))form.reset();
        setNotice(message);
      }
    }catch(err){setError((err as Error).message)}
    finally{setBusy(false)}
  }}>
    <fieldset disabled={busy}>
      {children}
      <button type="submit" className="account-submit">{busy?"Подождите…":submit}<ArrowRight size={17} aria-hidden="true"/></button>
      {secondary}
    </fieldset>
    {error&&<p role="alert">{error}</p>}
    {notice&&<p role="status">{notice}</p>}
  </form>;
}

export default function AccountProfile({uid,api,name,email}:Props){
  const cache=useQueryClient();
  const [code,showCode]=useState("");
  useEffect(()=>{
    if(!code)return;
    const timer=window.setTimeout(()=>showCode(""),120000);
    return ()=>window.clearTimeout(timer);
  },[code]);
  const options=useQuery({queryKey:["account-options"],queryFn:()=>api("openbrand/account/options")});
  const native=!!options.data?.recovery_code;
  const security=useQuery<Security>({queryKey:["account-security",uid],
    queryFn:()=>api("openbrand/account/security"),enabled:native,gcTime:0});
  const expires=security.data?.recovery_code_expires;
  return <div className="account-profile">
    <div className="profile-cover">
      <div><h1>Мой профиль</h1><p>{email}</p></div>
      <SignalPlate/>
    </div>
    <div className="profile-links" role="group" aria-label="Разделы профиля">
      <a href="#personal"><UserRound/>Данные</a>
      {native&&<a href="#recovery"><ShieldCheck/>Восстановление</a>}
      <a href="#password"><KeyRound/>Пароль</a>
      <a href="#sessions"><Monitor/>Сеансы</a>
    </div>
    <section id="personal" tabIndex={-1} className="account-panel">
      <div><h2>Личные данные</h2><p>Имя в рабочем пространстве OpenBrand.</p></div>
      <div>
      {options.isError&&<button onClick={()=>options.refetch()}>Повторить загрузку настроек</button>}
      {options.data?.edit_name?<AccountForm submit="Сохранить имя" execute={async data=>{
        const result=await api("openbrand/account/profile",{name:String(data.get("name")).trim()});
        cache.setQueryData(["me"],(old:{id:number;name:string}|undefined)=>old?.id===uid?{...old,name:result.name}:old);
        return "Имя сохранено.";
      }}>
        <label>Отображаемое имя<input key={name} defaultValue={name} autoComplete="name" name="name" required maxLength={150} pattern=".*\S.*"/></label>
      </AccountForm>:<p>{name}</p>}
      </div>
    </section>
    {native&&<section id="recovery" tabIndex={-1} className="account-panel recovery-panel">
      <div><h2>Восстановление доступа</h2>
        <p>Сохраните одноразовый код на случай, если забудете пароль. При смене пароля код перестанет действовать.</p>
      </div>
      <div>
      {security.isPending?<p role="status">Проверяем настройки…</p>:security.isError?
        <p role="alert">Настройки недоступны. <button onClick={()=>security.refetch()}>Повторить</button></p>:<>
        <p>{security.data.email_recovery?"Восстановление по почте доступно.":"Восстановление по почте недоступно."}</p>
        <p>{expires?`Резервный код действует до ${new Date(expires).toLocaleString("ru-RU")}.`:"Действующего резервного кода нет."}</p>
      </>}
      {code?<div className="recovery-secret">
        <p role="status">Сохраните код в менеджере паролей. Через 2 минуты он скроется. Повторно посмотреть его нельзя.</p>
        <label>Одноразовый резервный код
          <textarea dir="ltr" readOnly autoFocus autoComplete="off" spellCheck={false}
            rows={3} value={code} onFocus={event=>event.currentTarget.select()}/>
        </label>
        <button type="button" onClick={()=>showCode("")}>Я сохранил код, скрыть</button>
      </div>:security.isSuccess&&<AccountForm submit={expires?"Заменить резервный код":"Получить резервный код"}
        secondary={expires&&<button type="submit" value="revoke">Отозвать код</button>}
        execute={async(data,action)=>{
          const revoke=action==="revoke";
          if((revoke||expires)&&!window.confirm(revoke?"Отозвать резервный код?":"Заменить код? Предыдущий перестанет действовать."))return "";
          const result=await api(`openbrand/account/recovery/${revoke?"revoke":"issue"}`,{password:data.get("password")});
          if(!revoke)showCode(result.code);
          await security.refetch();
          return revoke?"Код отозван.":"Код создан.";
        }}>
        <label>Текущий пароль для управления кодом<input name="password" type="password" autoComplete="current-password" maxLength={128} required/></label>
      </AccountForm>}
      </div>
    </section>}
    <section id="password" tabIndex={-1} className="account-panel change-password">
      <div><h2>Смена пароля</h2>
        <p>Все сеансы завершатся. Потребуется войти снова{native?" и получить новый резервный код":""}.</p>
      </div>
      <AccountForm submit="Изменить пароль" execute={async data=>{
        if(data.get("new")!==data.get("repeat"))throw Error("Пароли не совпадают");
        await api("auth/password",{old:data.get("old"),new:data.get("new")});
        cache.clear();
        location.replace("/login");
        return "Пароль изменён.";
      }}>
        <label>Текущий пароль<input name="old" type="password" required maxLength={128} autoComplete="current-password"/></label>
        <label>Новый пароль (14–128 символов)<input name="new" type="password" required minLength={14} maxLength={128} autoComplete="new-password"/></label>
        <PasswordMeter name="new"/>
        <label>Повторите пароль<input name="repeat" type="password" required maxLength={128} autoComplete="new-password"/></label>
      </AccountForm>
    </section>
    <AccountSessions api={api} uid={uid}/>
  </div>;
}
