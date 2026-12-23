// Decorative drawings: only fixed paths and numeric positions enter the SVG.
const plateInk="var(--ink)",platePaper="var(--paper)",plateBlue="var(--accent)";
function block(x,y,w,d,h,fill=platePaper){
  return `<g transform="translate(${x} ${y})" fill="${fill}">
    <path d="M0 0l${w} ${w/2} -${d} ${d/2} -${w} -${w/2}Z"/>
    <path d="M-${d} ${d/2}l${w} ${w/2}v${h}l-${w} -${w/2}Z"/>
    <path d="M${w} ${w/2}l-${d} ${d/2}v${h}l${d} -${d/2}Z"/>
    <path d="M${w} ${w/2}l-${d} ${d/2}v${h}l${d} -${d/2}Z" fill="${plateInk}" opacity=".13"/>
  </g>`;
}
function repeatParts(count,part){
  return Array.from({length:count},(_,i)=>part(i)).join("");
}
function layer(i,shape){
  return `<g class="part" style="--i:${i}">${shape}</g>`;
}
function companyShape(id){
  if(id==="sever")return repeatParts(2,i=>{
    const x=70+i*36,y=21-i*15;
    return block(x,y,14,14,55)+block(x,y,14,14,7,plateBlue);
  })+block(111,49,80,68,26)+repeatParts(5,i=>
    `<path fill="${plateBlue}" d="M${49+i*15} ${93+i*7.5}l9 4.5v10l-9-4.5Z"/>`)+
    repeatParts(3,i=>block(104+i*16,50+i*8,9,47,5));
  if(id==="kontur")return repeatParts(3,i=>{
    const x=77+i*40,y=8+i*20;
    return block(x,y,32,36,64)+repeatParts(5,j=>
      `<path fill="${plateInk}" d="M${x-32} ${y+26+j*11}l24 12v7l-24-12Z"/>
       <circle stroke="none" fill="${plateBlue}" cx="${x-27}" cy="${y+32+j*11}" r="2"/>`);
  });
  if(id==="liniya")return block(116,20,78,70,54)+
    `<path fill="${plateBlue}" d="M52 80l39 19.5v26L52 106Z"/>
     <path d="M99 103.5l18 9v32l-18-9Z"/>`+
    repeatParts(6,i=>{
      const x=46+i*13,y=61+i*6.5;
      return `<path fill="${i%2?platePaper:plateBlue}" d="M${x} ${y}l13 6.5-18 17v6l-13-6.5v-6Z"/>
        <path fill="none" d="M${x-18} ${y+17}l13 6.5"/>`;
    });
  return "";
}
function drawWarehouse(host,index){
  const id=demoCompany.id;
  if(host.dataset.company!==id){
    host.dataset.company=id;
    host.innerHTML=`<svg viewBox="0 0 240 154" stroke="${plateInk}" stroke-width="1.4" fill="${platePaper}">
      ${companyShape(id)}<g class="detail"></g></svg>`;
  }
  host.dataset.branch=index;
  const additions=[
    `<path d="M158 35V14h48" fill="none" stroke="${plateBlue}"/>
     <circle cx="158" cy="35" r="4" fill="${plateBlue}"/>
     <path d="M181 21h35m-35 5h23"/>`,
    repeatParts(3,i=>`<g transform="translate(${162+i*6} ${108-i*6}) skewY(-26)">
      <rect width="43" height="46"/><path stroke="${plateBlue}" stroke-width="4" d="M7 10h17"/>
      <path d="M7 19h28M7 25h28M7 31h20"/></g>`),
    `<g transform="translate(143 96)" stroke-linejoin="round">
      <path d="M4 13 24 3 53 17 33 27Z M4 13 33 27V42L4 28Z M33 27 53 17V32L33 42Z"/>
      <path d="M8 19 29 29M8 23 29 33" opacity=".35"/>
      <path d="M35 28 55 18 67 24 75 35V41L55 51 35 41Z" fill="${plateBlue}"/>
      <path d="M35 28 47 34 67 24M47 34 55 45V51M55 45 75 35" fill="none"/>
      <path d="M49 34 66 26 72 34 55 42Z M38 31 45 34 50 42 38 36Z"/>
      <g fill="${plateInk}"><ellipse cx="15" cy="34" rx="4" ry="5.5"/><ellipse cx="43" cy="47" rx="4" ry="5.5"/></g>
    </g>`,
    `<path d="M130 46 163 16 214 30 222 72" fill="none" stroke="${plateBlue}"/>
     ${[[130,46],[163,16],[214,30],[222,72]].map(([x,y])=>`<circle cx="${x}" cy="${y}" r="5" fill="${plateBlue}"/>`).join("")}`,
    block(162,122,16,16,12)+block(184,103,16,16,20)+block(206,84,16,16,28,plateBlue)
  ];
  if(id==="kontur")additions[2]=`<path d="M163 109l25 13 32-16" fill="none" stroke="${plateBlue}" stroke-width="3"/>`+block(211,82,15,15,15,plateBlue);
  if(id==="liniya")additions[2]=block(172,100,23,23,21)+block(199,109,20,20,17,plateBlue);
  if(id==="vector-42"&&index===2)additions[2]=
    `<path class="shutter" d="M131 104l15-7v22l-15 7Z" fill="${plateBlue}"/>`+additions[2];
  host.querySelector(".detail").innerHTML=index<0?"":`<g class="arrival">${additions[index]}</g>`;
}

function drawPlate(host,id,choice=0,rows=[]){
  const reportExamples=demoCompany.rows;
  let shape="",note="";
  if(id==="research"){
    note=reportExamples[choice][0];
    shape=block(119,45,84,84,45);
    for(let i=3;i>=0;i--){
      const top=35+(3-i)*10-(choice===i?16:0);
      shape+=layer(3-i,`<g class="${choice===i?"folder":""}" transform="translate(${104-(3-i)*20} ${top}) skewY(26.565)">
        <path d="M0 0h12v-8h26l7 8h32v43H0Z" fill="${choice===i?plateBlue:platePaper}"/>
        <path d="M10 15h40M10 21h60" stroke="${choice===i?platePaper:plateInk}"/></g>`);
    }
    shape+=`<path d="M35 87l84 42 84-42v45l-84 42-84-42Z" fill="${platePaper}"/>
      <path d="M119 129v45M57 110l37 18v12l-37-18Z M64 119l22 11"/>`;
  }else if(id==="monitor"){
    note=reportExamples[choice][0];
    shape=block(120,116,53,53,9)+`<path d="M88 146l29-75 34 75-31-16Z" fill="${platePaper}"/>
      <path d="M117 71l3 59M88 146l31-5 32 5M101 112l30 9-35 7 47 6" fill="none"/>
      <g class="receiver"><path d="M50 95Q135 130 151 38Z" fill="${platePaper}"/>
      <ellipse cx="100" cy="66" rx="60" ry="22" transform="rotate(-30 100 66)" fill="${platePaper}"/>
      <path d="M54 92 74 21 148 39M74 21l26 45" fill="none"/>
      <circle cx="74" cy="21" r="4" fill="${plateBlue}"/></g>`;
    shape+=repeatParts(choice+1,i=>layer(i,`<path d="M${164+i*12} 44q22 15 13 39" stroke="${plateBlue}" stroke-width="2.5" fill="none"/>`));
  }else if(id==="analytics"){
    const counts=[0,0];
    rows.forEach(([time])=>counts[time<"12:00"?0:1]++);
    note=choice?"С 12:00":"До 12:00";
    shape=block(123,94,83,89,6);
    counts.forEach((value,i)=>{
      const h=value*92/Math.max(2,...counts);
      shape+=layer(i,block(103+i*43,104+i*21.5-h,30,44,h,choice===i?plateBlue:platePaper));
    });
  }else if(id==="reports"){
    note=`${rows.length} / ${reportExamples.length}`;
    shape=repeatParts(rows.length,i=>layer(i,`<g transform="translate(0 ${-i*19})">
      ${block(138,78,72,108,5)}
      <g transform="matrix(1 .5 -1 .5 138 89)">
        <path d="M0 0h23v10H0Z" fill="${plateBlue}"/>
        <path d="M0 22h54M0 30h54M0 38h35M0 57h54M0 65h44M0 73h30"/>
      </g></g>`));
  }else if(id==="about"){
    shape=layer(0,block(120,72,90,90,7))+layer(1,`<g transform="translate(22 0) scale(.82)">
      <image href="/site/warehouse.svg" width="240" height="154" class="about-print"/></g>`);
  }else if(id==="guide"){
    shape=repeatParts(4,i=>layer(i,block(62+i*38,124-i*31,32,42,14+i*10,i===3?plateBlue:platePaper)));
  }else if(id==="docs"){
    shape=layer(0,block(120,66,85,85,13))+layer(1,`<path fill="${platePaper}" d="M35 108l85-43 85 43-85 43Z"/>
      <path fill="${platePaper}" d="M35 108l48-55 79-39-42 51Z"/>
      <path d="M62 88l54-27M72 76l54-27M87 61l47-23M104 86l60 30M94 91l60 30M84 96l60 30" stroke="${plateBlue}"/>`);
  }else if(id==="faq"){
    shape=repeatParts(2,i=>layer(i,`<g transform="translate(${35+i*50} ${54+i*64}) skewY(-22)">
      <path d="M0 0h116v54H38L18 72V54H0Z" fill="${i?plateBlue:platePaper}"/>
      <path d="M14 16h60M14 25h84M14 34h70" stroke="${i?platePaper:plateInk}"/></g>`));
  }else if(id==="install"||id==="source"){
    shape=repeatParts(8,i=>`<path d="M${45+i*10} ${102+i*5}l-20 10v6M${125+i*10} ${140-i*5}l20 10v6" fill="none"/>`);
    shape+=block(120,47,83,83,18)+layer(1,block(120,31,53,53,21,plateBlue));
    shape+=`<path d="M120 43l29 14-29 15-29-15Z" stroke="${platePaper}" fill="none"/>`;
  }else if(id==="code"){
    shape=repeatParts(3,i=>layer(i,block(120,101-i*43,82,82,12,i===1?plateBlue:platePaper)));
    shape+=`<path d="m109 42-24 2 4 12m41-3 24 2-4 12m-27-26-10 29" stroke="${plateBlue}" stroke-width="3" fill="none"/>`;
  }
  let plate=host.querySelector(".iso-plate");
  if(!plate){
    plate=document.createElement("div");
    plate.className="iso-plate";
    plate.setAttribute("aria-hidden","true");
    host.querySelector("h2").after(plate);
  }
  plate.innerHTML=`<svg viewBox="0 0 240 212" fill="none" stroke="${plateInk}" stroke-width="1.35" stroke-linejoin="round">
    <g opacity=".32" stroke-width=".8" stroke-dasharray="3 4">
      <path d="M9 115l176-88M56 185l175-88M15 87l193 96M44 21l188 94M120 5v191"/>
    </g>
    ${shape}
  </svg>`;
  plate.dataset.scene=id;
  if(note){
    const caption=document.createElement("span");
    caption.textContent=note;
    plate.append(caption);
  }
}
