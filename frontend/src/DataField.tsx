import {useLayoutEffect, useRef} from "react";

// Fictional fragments only. Never populate the background from user or project data.
const snippets = [
  "«Доставили на день раньше»", "«Ответили за пару минут»", "«Удобно следить за заказом»",
  "«Пришлось ждать курьера»", "«Нашли нужную деталь»", "«Всё пришло в срок»",
  "Открытие нового склада", "Запуск сервиса в Перми", "Вышло обновление",
  "Сеть открывает филиал", "Опубликован годовой отчёт", "Новый маршрут доставки",
];
const words = ["Новости","Отзывы","Аналитика","События","Публикации","Бренд","Спрос","Динамика",
  "Источники","Обсуждения","Компания","Поставки","Рынок","Продукт","Репутация","Сервис"];
const glyphs = Array.from("АБВГДЖИКЛМНРСТФ+−∑#%/=[]<>");
const pick = (items:string[])=>items[Math.floor(Math.random()*items.length)];
const number = ()=>String(Math.floor(Math.random()*10**(1+Math.floor(Math.random()*5))));

export default function DataField(){
  const field=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    const root=field.current!;
    const form=root.nextElementSibling;
    if(!form)return;
    type Box={x:number;y:number;w:number;h:number};
    const positions=new Map<HTMLElement,Box>();
    let bounds:Box;
    let cellWidth=0,lineHeight=0;
    function overlaps(a:Box,b:Box){
      return a.x<b.x+b.w+16 && b.x<a.x+a.w+16 && a.y<b.y+b.h+12 && b.y<a.y+a.h+12;
    }
    function scatter(node:HTMLElement,initial=false){
      const previous=node.dataset.text;
      const old=positions.get(node);
      positions.delete(node);
      node.style.visibility="hidden";
      const roll=Math.random();
      const pool=roll<.19?snippets:roll<.43?words:roll<.72?glyphs:null;
      const used=new Set(Array.from(positions.keys(),el=>el.dataset.text));
      const choices=pool?.filter(text=>text!==previous&&!used.has(text));
      let text=choices?.length?pick(choices):number();
      if(text===previous)text=String(Number(text)+1);
      node.textContent=text;
      node.dataset.text=text;
      node.className=text.includes(" ")?"fragment":"";
      const {width,height}=area;
      const w=cellWidth*text.length,h=lineHeight;
      for(let attempt=0;attempt<48;attempt++){
        const x=12+Math.random()*(width-w-24),y=14+Math.random()*(height-h-28);
        const box={x,y,w,h};
        if(overlaps(box,bounds)||old&&overlaps(box,old))continue;
        if(Array.from(positions.values()).some(other=>overlaps(box,other)))continue;
        positions.set(node,box);
        Object.assign(node.style,{left:`${x}px`,top:`${y}px`,visibility:"visible"});
        break;
      }
      const duration=3.6+Math.random()*3.8;
      node.style.animationDuration=`${duration}s`;
      node.style.animationDelay=initial?`${-Math.random()*duration*.9}s`:"0s";
    }
    let area:DOMRect;
    const layout=()=>{
      area=root.getBoundingClientRect();
      const entry=form.getBoundingClientRect();
      bounds={x:entry.left-area.left-24,y:entry.top-area.top,w:entry.width+48,h:entry.height};
      const count=Math.max(4,Math.min(110,Math.floor((area.width*area.height-entry.width*entry.height)/12500)));
      positions.clear();
      root.replaceChildren();
      const probe=document.createElement("span");
      probe.textContent="0000000000";
      root.append(probe);
      const size=probe.getBoundingClientRect();
      cellWidth=size.width/10;
      lineHeight=size.height;
      probe.remove();
      for(let i=0;i<count;i++){
        const node=document.createElement("span");
        root.append(node);
        scatter(node,true);
      }
    };
    function renew(event:AnimationEvent){
      const node=event.target;
      if(!(node instanceof HTMLSpanElement)||node.parentNode!==root)return;
      const next=document.createElement("span");
      node.replaceWith(next);
      next.dataset.text=node.dataset.text;
      const old=positions.get(node);
      positions.delete(node);
      if(old)positions.set(next,old);
      scatter(next);
    }
    const motion=window.matchMedia("(prefers-reduced-motion: reduce)");
    let timer:number|undefined;
    function decode(){
      const phases=Array.from(positions.keys(),node=>({
        node,phase:node.getAnimations()[0]?.effect?.getComputedTiming().progress??.5
      }));
      for(const {node,phase} of phases){
        const text=node.dataset.text!;
        // Resolve left to right, then break the phrase back into symbols.
        const n=Math.floor(text.length*Math.min(1,phase/.34,(1-phase)/.29));
        if(n===text.length&&node.textContent===text)continue;
        node.textContent=text.slice(0,n)+Array.from(text.slice(n),char=>char===" "?" ":pick(glyphs)).join("");
      }
    }
    function sync(){
      window.clearInterval(timer);
      if(!motion.matches&&!document.hidden)timer=window.setInterval(decode,135);
      else for(const node of positions.keys())node.textContent=node.dataset.text!;
    }
    motion.addEventListener("change",sync);
    document.addEventListener("visibilitychange",sync);
    sync();
    const observer=new ResizeObserver(layout);
    observer.observe(root);
    observer.observe(form);
    root.addEventListener("animationend",renew);
    return ()=>{
      observer.disconnect();
      window.clearInterval(timer);
      motion.removeEventListener("change",sync);
      document.removeEventListener("visibilitychange",sync);
      root.removeEventListener("animationend",renew);
      root.replaceChildren();
    };
  },[]);
  return <div ref={field} className="data-field" aria-hidden="true"/>;
}
