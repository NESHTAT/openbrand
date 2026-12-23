import {useEffect, useState} from "react";
import {createPortal} from "react-dom";
import {useMutation, useQuery, useQueryClient} from "@tanstack/react-query";
import {BellRing, X} from "lucide-react";

type Notice = {
  run:number; project:number; subject:string; kind:"events"|"negative";
  total:number; excerpt:string; created:string;
};
type Props = {
  uid:number;
  api:(path:string,body?:unknown)=>Promise<any>;
  openFeed:(id:number)=>void;
};
const endpoint="openbrand/notifications";

export default function Notifications({uid,api,openFeed}:Props){
  const cache=useQueryClient();
  const key=["notifications",uid];
  const [visible,setVisible]=useState(!document.hidden);
  const [hover,setHover]=useState(false);
  const [focused,setFocused]=useState(false);
  useEffect(()=>{
    const sync=()=>setVisible(!document.hidden);
    document.addEventListener("visibilitychange",sync);
    return ()=>document.removeEventListener("visibilitychange",sync);
  },[]);
  const queue=useQuery<Notice[]>({
    queryKey:key, queryFn:()=>api(endpoint), enabled:visible,
    refetchInterval:12000, refetchOnWindowFocus:true, gcTime:0,
  });
  const {mutate:read,isPending,isError}=useMutation({
    mutationFn:(run:number)=>api(`${endpoint}/${run}/read`,{}),
    onSuccess:async (_,run)=>{
      await cache.cancelQueries({queryKey:key});
      cache.setQueryData<Notice[]>(key,old=>old?.filter(item=>item.run!==run));
      void cache.invalidateQueries({queryKey:key});
    },
  });
  const notice=queue.data?.[0];
  const id=notice?.run;
  useEffect(()=>{
    if(!visible||!id){setHover(false);setFocused(false)}
  },[visible,id]);
  useEffect(()=>{
    if(!id||!visible||focused||hover||isPending||isError)return;
    const timer=setTimeout(()=>read(id),12000);
    return ()=>clearTimeout(timer);
  },[id,visible,focused,hover,isPending,isError,read]);
  if(!notice||!visible)return null;
  return createPortal(
    <section className="ob-toast" aria-label="Новое уведомление"
      onPointerEnter={e=>{if(e.pointerType==="mouse")setHover(true)}}
      onPointerLeave={()=>setHover(false)}
      onFocus={()=>setFocused(true)} onBlur={()=>setFocused(false)}>
      <div role="status" key={notice.run}>
        <small><BellRing size={15}/>{notice.kind==="negative"?"Негативные упоминания":"Новые события"} · {notice.total}</small>
        <strong>{notice.subject}</strong>
        <p>{notice.excerpt}</p>
      </div>
      <button className="toast-close" aria-label="Закрыть уведомление" disabled={isPending}
        onClick={()=>read(notice.run)}><X size={16}/></button>
      <button disabled={isPending} onClick={()=>{openFeed(notice.project);read(notice.run)}}>
        Открыть в ленте
      </button>
      <time dateTime={notice.created}>{new Date(notice.created).toLocaleString("ru",{dateStyle:"short",timeStyle:"short"})}</time>
      {isError&&<p role="alert">Не удалось отметить как прочитанное. Повторите закрытие.</p>}
    </section>,document.body
  );
}
