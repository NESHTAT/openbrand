// The three studies use the same fictional company. No account or API is involved.
if(document.body.dataset.concept){
  const concept=document.body.dataset.concept;
  const canvas=document.querySelector(".artwork canvas");
  canvas.removeAttribute("aria-hidden");
  canvas.setAttribute("role","img");
  canvas.setAttribute("aria-label",{
    archive:"Архивная иллюстрация: открытие склада компании «Вектор 42» в Перми",
    identity:"Из названия компании, места и фрагментов публикаций складывается типографический отпечаток «Вектора 42»",
    connections:"Схема упоминаний: пресс-центр и газета сообщают об открытии склада «Вектора 42» в Перми, перевозчики обсуждают поставки"
  }[concept]);
  const ctx=canvas.getContext("2d");
  const motion=matchMedia("(prefers-reduced-motion: reduce)");
  const tau=Math.PI*2;
  let w,h,ink,paper,accent,dim,frame,started=performance.now();
  function line(points,color=ink,size=1){
    ctx.beginPath();
    points.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));
    ctx.strokeStyle=color;ctx.lineWidth=size;ctx.stroke();
  }
  function fill(points,color){
    ctx.beginPath();
    for(const [x,y] of points)ctx.lineTo(x,y);
    ctx.closePath();ctx.fillStyle=color;ctx.fill();
  }
  function dot(x,y,r,color){
    ctx.beginPath();ctx.arc(x,y,r,0,tau);ctx.fillStyle=color;ctx.fill();
  }
  function label(text,x,y,size,color=ink,align="left",font="ArchiveMono"){
    ctx.font=`${size}px ${font},monospace`;
    ctx.textAlign=align;ctx.textBaseline="middle";ctx.fillStyle=color;
    ctx.fillText(text,x,y);
  }

  // Two receding elevations, projected from the same corner. Build the print once per resize.
  function warehouse(){
    const print=document.createElement("canvas");
    print.width=1600;print.height=680;
    const g=print.getContext("2d");
    let seed=42;
    const random=()=>((seed=seed*16807%2147483647)/2147483647);
    for(const side of [-1,1]){
      const point=(u,v)=>[924+side*u*1190,48+u*(side<0?420:340)+v*(1-.64*u)*630];
      function plane(x,y,a,b,tone){
        g.beginPath();
        for(const [u,v] of [[x,y],[a,y],[a,b],[x,b]])g.lineTo(...point(u,v));
        g.closePath();g.fillStyle=`rgb(${tone} ${tone} ${tone})`;g.fill();
      }
      const base=side<0?155:70;
      plane(0,0,1,1,base);
      for(let j=0;j<390;j++){
        const x=j/390;
        plane(x,0,x+.0017,1,base+random()*54-26);
      }
      plane(0,0,1,.022,31);
      plane(0,.026,1,.034,211);
      plane(0,.43,1,.46,40);
      plane(0,.47,1,.49,201);
      for(let j=0;j<12;j++){
        const x=j*.086+.008;
        plane(x,.53,x+.073,.98,30);
        plane(x+.005,.54,x+.072,.97,base-25);
        for(let l=0;l<18;l++)plane(x+.005,.54+l*.024,x+.072,.543+l*.024,50);
        plane(x-.004,.498,x+.078,.52,18);
        plane(x+.019,.63,x+.057,.67,25);
        for(let k=0;k<4;k++){
          if(side<0&&j<3)continue;
          const a=x+k*.019;
          plane(a,.22,a+.017,.37,40+random()*34);
          plane(a,.22,a+.017,.227,207);
          plane(a,.292,a+.017,.298,117);
        }
      }
    }
    g.save();g.transform(1,-.28,0,1,650,211);
    g.fillStyle="#151515";g.font="bold 160px Arial";g.fillText("42",34,93);g.restore();
    const pixels=g.getImageData(0,0,1600,680);
    for(let i=0;i<pixels.data.length;i+=4){
      if(!pixels.data[i+3])continue;
      const value=pixels.data[i]+(random()-.5)*100;
      pixels.data[i]=pixels.data[i+1]=pixels.data[i+2]=value;
    }
    g.putImageData(pixels,0,0);
    return print;
  }
  const print=concept==="archive"?warehouse():null;
  // Focus the print on the detail that corresponds to each publication.
  const views=[
    ["Открытие склада",.575,.075,1],
    ["Планы на июнь",.475,.292,1.3],
    ["Очередь на разгрузку",.345,.77,1.54],
    ["Первая поставка",.735,.735,1.38]
  ];
  let current=0,publication=false,view=views[0].slice(1),from=view,changed=-1000;
  if(print){
    const timeline=document.querySelector(".case-timeline");
    const toggle=document.querySelector(".case-toggle");
    const content=document.querySelector(".case-content");
    const buttons=reportExamples.map(([time,source],i)=>{
      const button=document.createElement("button");
      button.textContent=time;
      button.setAttribute("aria-label",`${time} · ${source}`);
      button.setAttribute("aria-controls","case-content");
      button.onclick=()=>{
        started=-Infinity;
        if(i===current){render();return}
        from=view;
        current=i;
        changed=performance.now();
        update();
        render();
      };
      timeline.append(button);
      return button;
    });
    function update(){
      const [,source,summary,quote]=reportExamples[current];
      buttons.forEach((button,i)=>button.setAttribute("aria-pressed",String(i===current)));
      timeline.style.setProperty("--point",current);
      document.querySelector(".case-index").textContent=`0${current+1} / 04`;
      content.querySelector("h2").textContent=publication?source:views[current][0];
      content.querySelector("p").textContent=publication?`«${quote}»`:summary;
      toggle.textContent=publication?"К сводке":"Показать публикацию";
      if(!motion.matches)content.animate([{opacity:.15,transform:"translateY(5px)"},{opacity:1,transform:"none"}],{duration:240,easing:"ease-out"});
    }
    toggle.onclick=()=>{started=-Infinity;publication=!publication;update();render()};
    update();
  }
  function archive(t){
    const mix=motion.matches?1:1-Math.pow(1-Math.min(1,(performance.now()-changed)/540),3);
    view=from.map((value,i)=>value+(views[current][i+1]-value)*mix);
    const [u,v,zoom]=view;
    const width=Math.max(w,h*1.85)*zoom,height=width*.425;
    const x=Math.min(0,Math.max(w-width,w*.55-u*width));
    const y=Math.max(h-height,Math.min(h*.13,h*.56-v*height));
    ctx.save();
    if(document.body.classList.contains("dark"))ctx.filter="invert(1)";
    ctx.drawImage(print,x,y,width,height);
    ctx.restore();
    const px=x+width*u,py=y+height*v;
    const length=Math.min(w*.18,140,w-px-36),end=px+length;
    const top=Math.max(24,py-48);
    line([[px,py],[px+Math.min(length*.5,48),top],[end,top]],accent,1.5);
    dot(px,py,8,paper);dot(px,py,5,accent);
    ctx.fillStyle=accent;
    ctx.fillRect(end-1,top-12,34,24);
    label(`0${current+1}`,end+16,top,12,paper,"center");
    if(current===0&&w>440&&h>200){
      const size=Math.min(w*.1,h*.2,82);
      ctx.save();
      ctx.globalAlpha=mix;
      if(document.body.classList.contains("dark"))ctx.filter="invert(1)";
      for(let i=0;i<2;i++){
        ctx.drawImage(print,i?1070:659,i?156:80,216,216,4+i*(size+10),18,size,size);
      }
      ctx.restore();
    }
    dot(px,py,5,accent);
    if(t<1){
      ctx.fillStyle=paper;
      for(let i=0;i<40;i++){
        const remaining=Math.max(0,1-1.6*t+.6*((i*17)%40)/40);
        ctx.fillRect(i*w/40,h*(1-remaining),w/40+.5,h*remaining);
      }
    }
  }

  // Shared radial distortion keeps adjacent lines of type in the same order.
  function fingerprint(){
    const alphabet="  ВЕКТОР 42  ·  ПЕРМЬ  /  08:30  НОВЫЙ СКЛАД  ·  ЛОГИСТИКА  /  10:15  ДЕЛОВАЯ ГАЗЕТА  ·  ПОСТАВКИ ПО УРАЛУ  /  ";
    const step=Math.max(10,Math.min(w/82,14));
    const rx=Math.min(w*.43,h*1.36),ry=Math.min(h*.44,w*.43);
    const count=Math.floor(ry/(step*1.13));
    const compact=w<650;
    ctx.textAlign="center";ctx.textBaseline="middle";
    for(let j=0;j<count-1;j++){
      const r=1-j/count;
      const highlighted=j===Math.floor(count*.33);
      ctx.font=`${highlighted?650:480} ${step*.83}px ArchiveMono,monospace`;
      ctx.fillStyle=highlighted?accent:ink;
      const point=a=>{
        const bend=1+.088*Math.sin(a*3+r*.78)+.04*Math.cos(a*5)+.045*Math.sin(a*2);
        return [w*.5+rx*r*(Math.cos(a)*bend+.15*Math.sin(a)),h*.5+ry*r*Math.sin(a)*bend];
      };
      const begin=(j%3)*1.99+j*.07;
      let n=0,last=point(begin);
      for(let a=begin;a<begin+tau-.06;a+=step/(rx*r*7)){
        const p=point(a),dx=p[0]-last[0],dy=p[1]-last[1];
        if(Math.hypot(dx,dy)<step*.51)continue;
        const glyph=alphabet[(j*31+n++)%alphabet.length];
        if(Math.abs(p[0]-w/2)>48||Math.abs(p[1]-h/2)>16){
          ctx.save();ctx.translate(...p);ctx.rotate(Math.atan2(dy,dx));
          ctx.fillText(glyph,0,0);ctx.restore();
        }
        last=p;
      }
    }
    label("ВЕКТОР 42",w/2,h*.5,compact?11:14,accent,"center");
  }

  function connections(t){
    const size=Math.min(w,h*1.12),cx=w*.5,cy=h*.49;
    const nodes=[
      ["Пресс-центр",-.28,-.29],["Пермь",.23,-.33],["Склад",.31,-.04],
      ["Перевозчики",.22,.27],["Поставки",-.14,.34],["Деловая газета",-.34,.06]
    ];
    const font=Math.min(15,Math.max(10,w*.026));
    const coords=nodes.map(([,x,y])=>[cx+x*size,cy+y*size]);
    ctx.globalAlpha=.24;
    for(let i=1;i<=3;i++){
      ctx.beginPath();ctx.arc(cx,cy,size*i*.14,0,tau);ctx.lineWidth=.6;ctx.strokeStyle=dim;ctx.stroke();
    }
    ctx.globalAlpha=1;
    for(const [i,j] of [[0,2],[1,2],[2,3],[3,4],[4,5],[5,0]]){
      ctx.globalAlpha=.28*t;
      line([coords[i],coords[j]],dim);
    }
    coords.forEach(([x,y],i)=>{
      const k=Math.min(1,Math.max(0,t*1.6-i*.12));
      ctx.globalAlpha=.7;
      line([[cx,cy],[cx+(x-cx)*k,cy+(y-cy)*k]],i===2?accent:dim);
      ctx.globalAlpha=k;
      for(let j=0;j<26;j++){
        const angle=j*2.4,r=Math.sqrt(j+1)*size*.012;
        dot(x+Math.cos(angle)*r,y+Math.sin(angle)*r,1+j%3*.42,i===2?accent:dim);
      }
      dot(x,y,5,paper);dot(x,y,3.8,i===2?accent:ink);
      const name=nodes[i][0],ly=y+(y<cy?-1:1)*size*.085;
      ctx.font=`${font}px Geist`;
      const length=ctx.measureText(name).width+10;
      ctx.fillStyle=paper;ctx.fillRect(x-length/2,ly-font*.75,length,font*1.5);
      label(name,x,ly,font,ink,"center","Geist");
    });
    ctx.globalAlpha=1;
    dot(cx,cy,size*.116,paper);dot(cx,cy,size*.105,accent);
    label("Вектор 42",cx,cy,size*.036,paper,"center","Geist");
  }
  function render(){
    if(!ctx||document.hidden)return;
    if(motion.matches){started=-Infinity;changed=-Infinity}
    cancelAnimationFrame(frame);
    w=canvas.clientWidth;h=canvas.clientHeight;
    if(!w||!h)return;
    const scale=Math.min(2,devicePixelRatio);
    canvas.width=w*scale;canvas.height=h*scale;
    ctx.scale(scale,scale);
    const styles=getComputedStyle(document.body);
    [paper,ink,accent,dim]=["--paper","--ink","--accent","--dim"].map(name=>styles.getPropertyValue(name).trim());
    if(concept==="identity"){
      fingerprint();
      return;
    }
    function tick(){
      const t=motion.matches?1:Math.min(1,(performance.now()-started)/1250);
      ctx.clearRect(0,0,w,h);
      if(concept==="archive")archive(t);
      else connections(t);
      if(t<1||(print&&!motion.matches&&performance.now()-changed<555))frame=requestAnimationFrame(tick);
    }
    tick();
  }
  new ResizeObserver(render).observe(canvas);
  document.querySelector("#theme").addEventListener("click",render);
  motion.addEventListener("change",render);
  document.addEventListener("visibilitychange",render);
  Promise.all([document.fonts.load("12px ArchiveMono","Пермь"),document.fonts.load("12px ArchiveMono","42"),document.fonts.load("14px Geist","Пермь")]).then(render,render);
}
