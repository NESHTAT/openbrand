// Shared by the standalone brief and the archive. One fictional publication per summary.
const reportExamples=[
    ["08:30","Пресс-центр компании","«Вектор 42» открыл склад в Перми для поставок по Уралу.","Открыли в Перми новый склад. Отсюда будем отправлять грузы по Уралу."],
    ["10:15","Деловая газета","По словам директора, склад выйдет на полную мощность в июне.","Директор «Вектора 42» назвал июнь сроком выхода склада на полную мощность."],
    ["13:20","Форум перевозчиков","Один перевозчик сообщил о двухчасовом ожидании разгрузки.","На новом складе «Вектора 42» в Перми два часа ждали разгрузки."],
    ["17:40","Блог торговой сети","Торговая сеть получила первую поставку на день быстрее обычного.","Первая поставка с пермского склада «Вектора 42» заняла на день меньше обычного."]
];
if(document.body.dataset.art==="brief"){
  const examples=reportExamples;
  const story=document.querySelector(".story");
  const canvas=document.querySelector(".stream");
  const ctx=canvas.getContext("2d");
  const reduced=matchMedia("(prefers-reduced-motion: reduce)");
  let index=0,source=false,frame;

  // One strand per publication. The selected strand connects its source to the summary.
  function draw(progress=1){
    if(!ctx||!canvas.clientWidth||!canvas.clientHeight)return;
    const w=canvas.clientWidth,h=canvas.clientHeight,scale=Math.min(devicePixelRatio,2);
    if(canvas.width!==Math.round(w*scale)||canvas.height!==Math.round(h*scale)){
      canvas.width=Math.round(w*scale);
      canvas.height=Math.round(h*scale);
    }
    ctx.setTransform(scale,0,0,scale,0,0);
    ctx.clearRect(0,0,w,h);
    const styles=getComputedStyle(document.body);
    const amp=Math.min(h*.35,w*.095);
    examples.forEach((_,row)=>{
      const selected=row===index;
      ctx.fillStyle=styles.getPropertyValue(selected?"--accent":"--ink");
      const steps=Math.floor(w/6);
      for(let i=0;i<steps;i++){
        const t=i/steps,x=t*w;
        const offset=Math.sin(t*Math.PI*2+row*.88)*Math.sin(t*Math.PI)*amp;
        const y=h/2+offset+(row-1.5)*amp*.14;
        const peak=Math.max(0,1-Math.abs(t-(source?1-progress:progress))*9);
        ctx.globalAlpha=Math.sin(t*Math.PI)*(selected?.78+.22*peak:.24);
        ctx.beginPath();
        ctx.arc(x,y,selected?1.5+peak*2:1,0,Math.PI*2);
        ctx.fill();
      }
    });
  }
  function show(){
    const [time,name,summary,quote]=examples[index];
    story.querySelector("time").textContent=time;
    story.querySelector("strong").textContent=source?name:"Сводка";
    story.querySelector("p").textContent=source?`«${quote}»`:summary;
    story.querySelector(".source").textContent=source?"К сводке":"К публикации";
    story.querySelector(".position").textContent=`${index+1} / ${examples.length}`;
    cancelAnimationFrame(frame);
    if(reduced.matches)return draw();
    const start=performance.now();
    function tick(){
      const t=Math.min(1,(performance.now()-start)/1000);
      draw(t);
      if(t<1)frame=requestAnimationFrame(tick);
    }
    tick();
  }
  story.querySelector(".source").onclick=()=>{source=!source;show()};
  story.querySelector(".next").onclick=()=>{index=(index+1)%examples.length;show()};
  story.querySelector(".previous").onclick=()=>{index=(index+examples.length-1)%examples.length;show()};
  new ResizeObserver(()=>draw()).observe(canvas);
  document.querySelector("#theme").addEventListener("click",()=>draw());
  reduced.addEventListener("change",()=>{cancelAnimationFrame(frame);draw()});
  show();
}
