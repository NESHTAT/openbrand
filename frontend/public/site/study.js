// Local, fictional walkthrough. Time is a cutoff, not a live clock.
const studySteps=["research","monitor","analytics","reports"];
let studyLimit=reportExamples.length;
let studySource=0;
let studyPeriod=0;

function studyState(){
  return {studyLimit,studySource,studyPeriod,company:demoCompany.id};
}
function studyURL(section){
  const query=new URLSearchParams();
  if(section!=="home")query.set("section",section);
  if(demoCompany!==companies[0])query.set("company",demoCompany.id);
  if(studyLimit!==demoCompany.rows.length)query.set("limit",studyLimit);
  if(studySource)query.set("source",studySource);
  if(studyPeriod)query.set("period",studyPeriod);
  return location.pathname+(query.size?`?${query}`:"");
}
function restoreStudy(state){
  studyPeriod=state?.studyPeriod===1?1:0;
  if(Number.isInteger(state?.studyLimit)&&state.studyLimit>=1&&state.studyLimit<=demoCompany.rows.length)
    studyLimit=state.studyLimit;
  if(Number.isInteger(state?.studySource)&&state.studySource>=0&&state.studySource<demoCompany.rows.length)
    studySource=state.studySource;
}

function renderStudy(article,id,open,syncLinks){
  const reportExamples=demoCompany.rows;
  const step=studySteps.indexOf(id);
  const labels=studySteps.map(key=>document.querySelector(`[data-section="${key}"]`).textContent);
  const captions=[
    `Что известно о ${demoCompany.topic}? Выберите источник и сравните сводку с публикацией.`,
    "Выберите время, чтобы увидеть, как за день менялась картина. Этот выбор сохранится в аналитике и отчёте.",
    "Сравните число публикаций до и после полудня. Выберите столбец, чтобы проверить, что попало в подсчёт.",
    demoCompany.event
  ];
  function add(parent,tag,text="",className=""){
    const node=document.createElement(tag);
    node.className=className;
    node.textContent=text;
    parent.append(node);
    return node;
  }
  const scene=add(article,"section","","study");
  scene.dataset.step=id;
  add(scene,"small",`0${step+1} / 04   ·   ${demoCompany.name}   ·   Вымышленный пример`);
  add(scene,"h2",id==="reports"?`Отчёт · ${demoCompany.name}`:labels[step]);
  add(scene,"p",captions[step]);
  const rows=reportExamples.slice(0,studyLimit);
  const controls=add(scene,"div","","study-controls");
  const result=add(scene,"div","","study-result");
  result.setAttribute("aria-live","polite");
  result.setAttribute("aria-atomic","true");
  const actions=add(scene,"div","","study-actions");
  function choose(names,selected,change){
    const buttons=names.map((name,i)=>{
      const button=add(controls,"button",name);
      button.onclick=()=>{
        show(i);
        history.replaceState({section:id,...studyState()},"",studyURL(id));
        syncLinks(id);
      };
      return button;
    });
    function show(i){
      buttons.forEach((button,j)=>button.setAttribute("aria-pressed",String(i===j)));
      result.replaceChildren();
      change(i);
      drawPlate(scene,id,i,rows);
    }
    show(selected);
    return buttons;
  }
  function record([time,source,summary,quote]){
    const details=add(result,"details");
    const head=add(details,"summary");
    add(head,"time",time);
    add(head,"span",source);
    add(details,"p",summary);
    add(details,"blockquote",`«${quote}»`);
  }
  if(id==="research"){
    choose(reportExamples.map(([,source])=>source),studySource,i=>{
      studySource=i;
      const [time,source,summary,quote]=reportExamples[i];
      add(result,"small",`Сводка / ${time}`);
      add(result,"h3",summary);
      add(result,"blockquote",`«${quote}»`);
      add(result,"small",`ИСТ. 0${i+1} / ${source}`);
    });
  }else if(id==="monitor"){
    choose(reportExamples.map(([time])=>time),studyLimit-1,i=>{
      if(studyLimit!==i+1)studyPeriod=0;
      studyLimit=i+1;
      controls.style.setProperty("--progress",i/(reportExamples.length-1));
      add(result,"small",`Публикации к ${reportExamples[i][0]}: ${studyLimit} из ${reportExamples.length}`);
      reportExamples.slice(0,studyLimit).reverse().forEach(record);
      result.querySelector("details").open=true;
    });
  }else{
    const cutoff=rows.at(-1)[0];
    const timeLabel=id==="reports"?`К ${cutoff}`:`К ${cutoff} · Публикаций: ${rows.length}`;
    add(scene,"button",`${timeLabel} · Изменить время`,"cutoff").onclick=()=>open("monitor");
    scene.insertBefore(scene.lastChild,controls);
    const periods=[rows.filter(([t])=>t<"12:00"),rows.filter(([t])=>t>="12:00")];
    const names=["До 12:00","С 12:00"];
    if(id==="analytics"){
      const bars=choose(names,studyPeriod,i=>{
        studyPeriod=i;
        if(!periods[i].length){
          add(result,"p",i?"В выбранном срезе ещё нет публикаций после полудня.":"В выбранном срезе нет публикаций до полудня.");
        }else periods[i].forEach(record);
      });
      bars.forEach((bar,i)=>{
        const total=periods[i].length;
        add(bar,"b",String(total));
        bar.style.setProperty("--share",total/rows.length);
      });
    }else{
      drawPlate(scene,id,0,rows);
      const totals=add(scene,"dl","","report-totals");
      scene.insertBefore(totals,controls);
      for(const [label,value] of [["Публикации",rows.length],["Источники",new Set(rows.map(row=>row[1])).size]]){
        const metric=add(totals,"div");
        add(metric,"dt",label);
        add(metric,"dd",String(value));
      }
      controls.setAttribute("role","group");
      controls.setAttribute("aria-label","Публикации по времени");
      const groups=[rows,...periods];
      const filters=["Все",...names].map((label,i)=>{
        const button=add(controls,"button",label);
        add(button,"b",String(groups[i].length));
        button.style.setProperty("--share",groups[i].length/rows.length);
        button.disabled=!groups[i].length;
        button.onclick=()=>{
          filters.forEach((filter,j)=>filter.setAttribute("aria-pressed",String(i===j)));
          result.replaceChildren();
          groups[i].forEach(record);
          result.lastElementChild.open=true;
        };
        return button;
      });
      filters[0].click();
    }
  }
  const next=(step+1)%studySteps.length;
  add(actions,"button",`${labels[next]} →`,"next-study").onclick=()=>open(studySteps[next]);
}
