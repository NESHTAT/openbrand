import {useMutation,useQuery} from "@tanstack/react-query";

type Session={
  id:number;current:boolean;created:string|null;expires:string;
  browser?:string|null;platform?:string|null;
};
function time(value:string|null){
  return value&&Number.isFinite(Date.parse(value))?new Date(value).toLocaleString("ru-RU"):"—";
}

export default function AccountSessions({api,uid}:{
  api:(path:string,body?:unknown)=>Promise<any>;uid:number;
}){
  const sessions=useQuery<Session[]>({
    queryKey:["auth/sessions",uid],queryFn:()=>api("auth/sessions"),gcTime:0,retry:false,
  });
  const revoke=useMutation({
    mutationFn:(id:number|"others")=>
      api(id==="others"?"auth/sessions/revoke-others":`auth/sessions/${id}/revoke`,{}),
    onSettled:async()=>{await sessions.refetch()},
    retry:false,gcTime:0,
  });
  const busy=revoke.isPending||sessions.isFetching;
  function confirmRevoke(session?:Session){
    if(busy||session?.current)return;
    if(window.confirm(session?"Завершить выбранный сеанс? На том устройстве потребуется повторный вход.":"Завершить все сеансы, кроме текущего?"))
      revoke.mutate(session?.id??"others");
  }
  return <section id="sessions" tabIndex={-1} className="account-panel session-list" aria-label="Активные сеансы">
    <div><h2>Активные сеансы</h2>
      <button type="button" disabled={busy} onClick={()=>{revoke.reset();void sessions.refetch()}}>Обновить список</button>
    </div>
    <div>
    {sessions.isFetching&&<p role="status">Загрузка сеансов…</p>}
    {sessions.isError&&<p role="alert">Не удалось загрузить сеансы. Обновите список.</p>}
    {revoke.isError&&<p role="alert">Не удалось завершить сеанс. Проверьте список.</p>}
    {revoke.isSuccess&&<p role="status">Выбранные сеансы завершены.</p>}
    {sessions.isSuccess&&<>
      {sessions.data.map(s=><article key={s.id}>
        <strong id={`session-device-${s.id}`}>{[s.browser,s.platform].filter(Boolean).join(" · ")||"Браузер неизвестен"}</strong>
        {s.current&&<span>Текущий сеанс</span>}
        <p id={`session-time-${s.id}`}>Начало: {time(s.created)} · Истекает: {time(s.expires)}</p>
        {!s.current&&<button type="button" disabled={busy}
          aria-describedby={`session-device-${s.id} session-time-${s.id}`}
          onClick={()=>confirmRevoke(s)}>Завершить сеанс</button>}
      </article>)}
      {sessions.data.some(s=>!s.current)?<button type="button" disabled={busy}
        onClick={()=>confirmRevoke()}>Завершить остальные сеансы</button>:<p>Других активных сеансов нет.</p>}
    </>}
    </div>
  </section>;
}
