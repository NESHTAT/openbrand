const theme=document.querySelector("#theme");
const params=new URLSearchParams(location.search);
const art=params.get("art");
const mode=["archive","blueprint","signal","brief"].includes(art)?art:null;
const edition=["archive","identity","connections"].includes(params.get("concept"));
if(mode||edition)delete document.body.dataset.map;
if(mode){
  delete document.body.dataset.concept;
  document.body.dataset.art=mode;
  document.querySelector("h1").innerHTML="Что известно<br> <span>о&nbsp;компании<i>?</i></span>";
  document.querySelector(".intro p").innerHTML="Собирайте новости, отзывы и публикации о компаниях,<br> продуктах и конкурентах. Проверяйте факты по источникам.";
  document.querySelector('[data-open="guide"]').textContent="Как работать";
}else if(edition){
  document.body.dataset.concept=params.get("concept");
}
let dark=matchMedia("(prefers-color-scheme: dark)").matches;
try{dark=(localStorage.getItem("ob:site-theme")??(dark?"dark":"light"))==="dark"}catch{}
function applyTheme(){
  document.body.classList.toggle("dark",dark);
  theme.setAttribute("aria-pressed",String(dark));
}
applyTheme();
theme.onclick=()=>{
  dark=!dark;
  applyTheme();
  try{localStorage.setItem("ob:site-theme",dark?"dark":"light")}catch{}
};
for(const button of document.querySelectorAll("[data-open]")){
  const dialog=document.getElementById(button.dataset.open);
  button.onclick=()=>{
    dialog.showModal();
    dialog.scrollTop=0;
  };
  dialog.querySelector(".close").onclick=()=>dialog.close();
  dialog.addEventListener("click",event=>{
    if(event.target!==dialog)return;
    const b=dialog.getBoundingClientRect();
    if(event.clientX<b.left||event.clientX>b.right||event.clientY<b.top||event.clientY>b.bottom)dialog.close();
  });
}

if(mode&&mode!=="brief"){
const field=document.querySelector(".signal");
const photo=field.querySelector("img");
const canvas=field.querySelector("canvas");
const ctx=canvas.getContext("2d");
const motion=matchMedia("(prefers-reduced-motion: reduce)");
const plate=document.createElement("canvas");
const glyphs="01+×#%0123456789";
let density,frame,start=0,pointer;

// Remove the uniform sky, keeping the mast, dish and buildings as a single ink plate.
function prepare(){
  if(!ctx||!photo.naturalWidth)return;
  plate.width=photo.naturalWidth;
  plate.height=photo.naturalHeight;
  const source=plate.getContext("2d");
  source.drawImage(photo,0,0);
  let image;
  try{image=source.getImageData(0,0,plate.width,plate.height)}
  catch{return} // Leave the original photograph visible if pixel access is blocked.
  density=new Uint8Array(plate.width*plate.height);
  for(let i=0;i<density.length;i++){
    const edge=Math.min(i%plate.width,plate.width-1-i%plate.width);
    const ink=Math.max(0,216-image.data[i*4])*1.44*Math.min(1,edge/95);
    image.data[i*4+3]=ink;
    density[i]=image.data[i*4+3];
  }
  source.putImageData(image,0,0);
  source.globalCompositeOperation="source-in";
  source.fillStyle="#151617";
  source.fillRect(0,0,plate.width,plate.height);
  start=performance.now();
  paint();
}

function paint(){
  cancelAnimationFrame(frame);
  if(!density||!field.clientHeight||document.hidden)return;
  field.classList.add("ready");
  const w=field.clientWidth,h=field.clientHeight,dpr=Math.min(devicePixelRatio,2);
  if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){
    canvas.width=Math.round(w*dpr);
    canvas.height=Math.round(h*dpr);
  }
  ctx.setTransform(dpr,0,0,dpr,0,0);
  ctx.clearRect(0,0,w,h);
  const signal=mode==="signal";
  const width=signal?Math.min(w*1.94,h*1.74):Math.min(w*1.65,h*2.15);
  const height=width*plate.height/plate.width;
  const top=Math.max(0,h-height);
  ctx.translate(0,top);
  const x0=w/2-width*(signal ? .548 : .5);
  if(signal){
    // The marker follows the feed horn in the photograph at every aspect ratio.
    field.style.setProperty("--feed-x",`${x0+width*.677}px`);
    field.style.setProperty("--feed-y",`${top+height*.18}px`);
  }
  const progress=motion.matches||mode!=="signal"?1:Math.min(1,(performance.now()-start)/1400);
  const blue=mode==="blueprint";
  const accent=dark?"#95a5ff":"#2945d6";
  if(!blue){
    ctx.save();
    ctx.globalAlpha=mode==="archive"?1:progress*.85;
    if(dark)ctx.filter="invert(1)";
    ctx.drawImage(plate,x0,0,width,height);
    ctx.restore();
  }
  if(mode==="archive")return;
  const step=blue?3:Math.max(6,Math.round(width/110));
  ctx.font=`${step}px monospace`;
  ctx.textAlign="center";
  ctx.textBaseline="middle";
  const focus=pointer&&[pointer[0],pointer[1]-Math.max(0,h-height)];
  if(focus){
    ctx.save();
    ctx.globalCompositeOperation="destination-out";
    const mask=ctx.createRadialGradient(...focus,10,...focus,76);
    mask.addColorStop(0,"#000");
    mask.addColorStop(1,"transparent");
    ctx.fillStyle=mask;
    ctx.fillRect(focus[0]-76,focus[1]-76,152,152);
    ctx.restore();
  }
  for(let y=0;y<Math.min(h,height);y+=step){
    for(let x=0;x<width;x+=step){
      const i=Math.floor(y/height*plate.height)*plate.width+Math.floor(x/width*plate.width);
      const strength=density[i]/255;
      if(strength<.04)continue;
      const px=x+x0;
      if(blue){
        ctx.fillStyle=accent;
        const side=step*Math.sqrt(strength)*1.12;
        ctx.fillRect(px,y,side,side);
      }else{
        const active=focus&&Math.hypot(px-focus[0],y-focus[1])<68;
        ctx.fillStyle=active?accent:dark?"#f5f5f3":"#151617";
        ctx.globalAlpha=strength*(active?1:1-progress*.68);
        const drift=(1-progress)**2;
        ctx.fillText(glyphs[(i+Math.floor(progress*14))%glyphs.length],px+drift*(i%151-75),y+drift*(i%97-48));
      }
    }
  }
  ctx.globalAlpha=1;
  if(progress<1)frame=requestAnimationFrame(paint);
}
if(mode==="signal"){
  field.onpointermove=event=>{
    if(motion.matches||event.pointerType!=="mouse")return;
    pointer=[event.offsetX,event.offsetY];
    cancelAnimationFrame(frame);
    frame=requestAnimationFrame(paint);
  };
  field.onpointerleave=()=>{pointer=null;paint()};
}
motion.addEventListener("change",()=>{pointer=null;paint()});
document.addEventListener("visibilitychange",paint);
  theme.addEventListener("click",paint);
  new ResizeObserver(paint).observe(field);
  photo.addEventListener("load",prepare,{once:true});
  photo.src=photo.dataset.src;
}
