if(document.body.hasAttribute("data-map")){
  const $=selector=>document.querySelector(selector);
  const main=$("main");
  main.replaceChildren($("#map-template").content.cloneNode(true));
  main.id="explorer";
  const language=$("#language");
  (language||$("#theme")).before($(".product-links"));
  const workspace=$("#workspace"),tree=$("#tree"),viewport=$("#viewport");
  const root=$("#root"),branches=$("#branches"),svg=$("#tree > svg");
  const article=$("#reading"),restore=$("#restore"),menu=$("#sections");
  const narrow=matchMedia("(max-width:860px)");
  const reduced=matchMedia("(prefers-reduced-motion: reduce)");
  $(".dish-ribs").innerHTML=repeatParts(17,i=>{
    const x=(i-8)*23;
    return `<path d="M${x} 0Q${x*.85} 108 ${x*.17} 125"/>`;
  });
  $(".dish-grid").innerHTML=[.22,.42,.6,.75,.87,.96].map(k=>
    `<ellipse rx="${184*k}" ry="${65*k}"/>`).join("")+repeatParts(18,i=>{
    const angle=i*Math.PI/18,x=184*Math.cos(angle),y=65*Math.sin(angle);
    return `<path d="M${x} ${y}L${-x} ${-y}"/>`;
  });
  const preview=$("#app-preview");
  const screens=[
    ["overview","Обзор","Сравните число упоминаний по дням и выберите период для проверки."],
    ["mentions","Упоминания","Найдите негативный отзыв и откройте публикацию, чтобы проверить контекст."],
    ["sources","Источники","Проверьте адрес ленты и разрешение на сбор до запуска мониторинга."]
  ];
  let screenId="overview";
  const mobileScreen=matchMedia("(max-width:600px)");
  function displayScreen(id){
    screenId=id;
    const [,title,caption]=screens.find(([key])=>key===id);
    const theme=document.body.classList.contains("dark")?"dark":"light";
    const src=`/site/${id}-${mobileScreen.matches?390:1440}-${theme}.png`;
    for(const button of main.querySelectorAll(".screen-options button")){
      button.setAttribute("aria-pressed",String(button.dataset.screen===id));
    }
    for(const image of main.querySelectorAll("#tour img,#app-preview[open] img")){
      image.alt=`OpenBrand · ${title} проекта «Вектор 42»`;
      image.src=src;
    }
    $("#app-preview p").textContent=caption;
  }
  for(const host of main.querySelectorAll(".screen-options")){
    for(const [id,title,caption] of screens){
      const button=element("button",title,host);
      button.dataset.screen=id;
      if(host.closest("#tour"))element("span",caption,button);
      button.onclick=()=>displayScreen(id);
    }
  }
  function showScreen(id){
    preview.showModal();
    displayScreen(id);
    preview.scrollTop=0;
  }
  $("#see-app").onclick=()=>showScreen("overview");
  $("#tour figure button").onclick=()=>showScreen(screenId);
  mobileScreen.addEventListener("change",()=>displayScreen(screenId));
  $("#theme").addEventListener("click",()=>displayScreen(screenId));
  displayScreen(screenId);
  $("#app-preview button").onclick=()=>preview.close();
  $("#try-study").onclick=()=>open("research");
  const sections={
    about:["О проекте","OpenBrand — проект НЕШТАТ для PR-команд и продуктовых команд. Он собирает упоминания компаний, продуктов и тем из открытых источников и связывает выводы с конкретными публикациями.","В демо выберите одну из четырёх вымышленных компаний и проверьте, как меняется отчёт при выборе другого периода. Демо работает без регистрации в браузере."],
    downloads:["Начните с OpenBrand"],
    source:["Запуск из исходников","Для macOS понадобится локальная копия проекта с файлом background.py. В терминале перейдите в корень openBrand. Требования и команды приведены в инструкции для macOS."],
    docs:["Документация","Попробуйте демо в браузере или настройте свой проект в локальной копии OpenBrand. Демо использует вымышленные данные и не запускает сбор."],
    faq:["Вопросы","Где взять приложение? Проверенные сборки и контрольные суммы доступны в разделе «Загрузки».","Карта показывает реальные данные? Нет, компания и все четыре публикации вымышлены.","Нужна регистрация на сайте? Нет. Приложение запускается отдельно."]
  };
  const vectorGroups=[
    ["Досье",[
      ["Компания","«Вектор 42» объявил об открытии нового склада в Перми.",0],
      ["География","Компания планирует отправлять грузы из Перми по Уралу.",0],
      ["Руководство","Директор назвал срок выхода склада на полную мощность — июнь.",1],
      ["Первая поставка","Торговая сеть сообщила о получении первой поставки с пермского склада.",3]
    ]],
    ["Публикации",reportExamples.map(([time,name],i)=>[`${time} · ${name}`,null,i])],
    ["Услуги",[
      ["Поставки по Уралу","Компания объявила о планах отправлять грузы с нового склада в Перми по Уралу.",0],
      ["Разгрузка","Перевозчик сообщил, что на новом складе два часа ждали разгрузки.",2],
      ["Доставка в сеть","По сообщению сети, первая поставка с пермского склада заняла на день меньше обычного.",3]
    ]],
    ["Упоминания",[
      ["Пресс-центр","Компания сообщила об открытии склада и назвала регион будущих поставок.",0],
      ["Деловая пресса","Газета привела слова директора о планах на июнь.",1],
      ["Перевозчики","Участник форума упомянул склад. Это не подтверждает договорных отношений.",2],
      ["Торговая сеть","В блоге сети сравнили срок первой поставки с привычным сроком доставки.",3]
    ]],
    ["Аналитика",[
      ["Открытие склада","Компания сообщила об открытии склада, но не указала объём отправок.",0],
      ["Планы на июнь","Выход на полную мощность — план директора, а не установленный результат.",1],
      ["Время ожидания","Два часа ожидания — один описанный случай. По нему нельзя определить среднее время ожидания разгрузки.",2],
      ["Срок доставки","Сеть получила одну поставку на день быстрее обычного. Для вывода о динамике нужны другие наблюдения.",3]
    ]]
  ];
  function element(tag,text,parent){
    const node=document.createElement(tag);
    node.textContent=text;
    parent.append(node);
    return node;
  }
  let groups=vectorGroups;
  const picker=$("#demo-company");
  const options=$("#company-options");
  const choices=companies.map(company=>{
    const option=element("button",company.name,options);
    option.type="button";
    option.setAttribute("role","option");
    option.tabIndex=-1;
    option.onclick=()=>{
      closeChoices(true);
      if(company===demoCompany)return;
      changeCompany(company.id);
      restoreStudy({studySource:0,studyLimit:demoCompany.rows.length});
      history.pushState({section:"home",...studyState()},"",studyURL("home"));
      syncLinks("home");
    };
    return option;
  });
  function closeChoices(returnFocus=false){
    options.hidden=true;
    picker.setAttribute("aria-expanded","false");
    if(returnFocus)picker.focus({preventScroll:true});
  }
  function showChoices(){
    picker.setAttribute("aria-expanded","true");
    options.hidden=false;
    choices[companies.indexOf(demoCompany)].focus({preventScroll:true});
    options.scrollIntoView({block:"nearest",inline:"nearest"});
  }
  picker.onclick=()=>options.hidden?showChoices():closeChoices(true);
  picker.onkeydown=event=>{
    if(event.key==="ArrowDown"||event.key==="ArrowUp"){
      event.preventDefault();
      showChoices();
    }
  };
  options.onkeydown=event=>{
    const index=choices.indexOf(event.target);
    let next;
    switch(event.key){
      case "Escape":event.stopPropagation();closeChoices(true);break;
      case "ArrowDown":next=index+1;break;
      case "ArrowUp":next=index-1;break;
      case "Home":next=0;break;
      case "End":next=choices.length-1;break;
      default:return;
    }
    event.preventDefault();
    if(next!==undefined)choices[(next+choices.length)%choices.length].focus();
  };
  const switcher=picker.parentElement;
  document.addEventListener("pointerdown",event=>{
    if(!options.hidden&&!switcher.contains(event.target))closeChoices();
  });
  document.addEventListener("focusin",event=>{
    if(!options.hidden&&!options.contains(event.target)&&event.target!==picker)closeChoices();
  });
  switcher.addEventListener("keydown",event=>{
    if(event.key==="Tab"&&!options.hidden)closeChoices(true);
  });
  function populate(leaves,i){
    leaves.replaceChildren();
    groups[i][1].forEach(([title,,source],item)=>{
      const leaf=element("button","",leaves);
      leaf.style.setProperty("--item",item);
      const [time,name]=demoCompany.rows[source];
      element("span",`ИСТ. 0${source+1} / ${time}`,leaf);
      element("b",i===1?name:title,leaf);
      leaf.onclick=()=>openReport(i,item);
    });
  }
  const forks=groups.map(([name],i)=>{
    const fork=element("div","",branches);
    fork.className="fork";
    fork.style.setProperty("--order",i);
    const button=element("button",name,fork);
    button.className="branch";
    const leaves=element("div","",fork);
    leaves.className="leaves";
    leaves.id=`leaves-${i}`;
    button.setAttribute("aria-controls",leaves.id);
    button.setAttribute("aria-expanded",String(i===1));
    leaves.hidden=i!==1;
    populate(leaves,i);
    button.onclick=event=>{
      if(event.detail&&button.dataset.moved)return;
      const expand=leaves.hidden;
      const before=button.getBoundingClientRect().top;
      const positions=forks.map(({button})=>button.getBoundingClientRect().top);
      forks.forEach(item=>{
        item.leaves.hidden=item.button!==button||!expand;
        item.button.setAttribute("aria-expanded",String(!item.leaves.hidden));
        item.button.style.top="";
      });
      branches.style.gridTemplateRows=forks.map(item=>item.leaves.hidden?"1fr":"1.45fr").join(" ");
      if(narrow.matches)window.scrollBy(0,button.getBoundingClientRect().top-before);
      else if(!reduced.matches){
        forks.forEach(({button},j)=>{
          button.getAnimations().forEach(a=>a.cancel());
          const dy=positions[j]-button.getBoundingClientRect().top;
          button.animate([{transform:`translateY(${dy}px)`},{transform:"translateY(0)"}],{duration:380,easing:"cubic-bezier(.2,.8,.2,1)"});
        });
        follow(400);
      }
      draw();
    };
    draggable(button);
    return {fork,button,leaves};
  });
  root.onclick=()=>{
    branches.hidden=!branches.hidden;
    root.setAttribute("aria-expanded",String(!branches.hidden));
    draw();
  };
  // Measure native controls rather than keeping a second hit map in the SVG.
  const paths=new Map();
  const warehouse=tree.querySelector(".warehouse");
  function updateWarehouse(){
    const active=branches.hidden?-1:forks.findIndex(f=>!f.leaves.hidden);
    if(warehouse.dataset.branch!==String(active)||warehouse.dataset.company!==demoCompany.id)drawWarehouse(warehouse,active);
  }
  let until=0,frame;
  function follow(ms){
    until=Math.max(until,performance.now()+ms);
    cancelAnimationFrame(frame);
    function tick(){
      draw();
      if(performance.now()<until)frame=requestAnimationFrame(tick);
    }
    frame=requestAnimationFrame(tick);
  }
  function draw(){
    updateWarehouse();
    const bounds=tree.getBoundingClientRect();
    const scale=bounds.width/tree.offsetWidth;
    if(!scale)return;
    const active=new Set();
    function connect(parent,child,highlight){
      const a=parent.getBoundingClientRect(),b=child.getBoundingClientRect();
      const x=((narrow.matches?a.left:a.right)-bounds.left)/scale+(narrow.matches?4:9);
      const y=((narrow.matches?a.bottom-6:a.top+a.height/2)-bounds.top)/scale;
      const end=(b.left-bounds.left)/scale-7,top=(b.top+b.height/2-bounds.top)/scale;
      const mid=(end+x)/2;
      let path=paths.get(child);
      if(!path){
        path=document.createElementNS(svg.namespaceURI,"path");
        path.setAttribute("pathLength","1");
        path.classList.toggle("twig",parent!==root);
        paths.set(child,path);
        svg.append(path);
      }
      path.setAttribute("d",narrow.matches?`M${x} ${y} V${top-10} Q${x} ${top} ${x+10} ${top} H${end}`:
        `M${x} ${y} C${mid} ${y} ${mid} ${top} ${end} ${top}`);
      path.classList.toggle("active",highlight);
      if(parent!==root&&!reduced.matches){
        if(!path.pulse){
          const pulse=document.createElementNS(svg.namespaceURI,"circle");
          pulse.setAttribute("r","2.6");
          pulse.style.setProperty("--item",child.style.getPropertyValue("--item"));
          svg.append(pulse);
          path.pulse=pulse;
        }
        path.pulse.style.offsetPath=`path("${path.getAttribute("d")}")`;
      }
      active.add(child);
    }
    const target=branches.querySelector("button:hover,button:focus-visible");
    if(!branches.hidden)for(const {fork,button,leaves} of forks){
      connect(root,button,target?fork.contains(target):!leaves.hidden);
      if(!leaves.hidden)for(const leaf of leaves.children)connect(button,leaf,leaf.matches(":hover,:focus-visible"));
    }
    for(const [child,path] of paths)if(!active.has(child)){path.pulse?.remove();path.remove();paths.delete(child)}
  }
  for(const event of ["pointerover","pointerout","focusin","focusout"])branches.addEventListener(event,draw);
  function draggable(button){
    let start;
    button.onpointerdown=e=>{
      if(e.button!==0||!e.isPrimary)return;
      delete button.dataset.moved;
      start=[e.clientX-(parseFloat(button.style.left)||0),e.clientY-(parseFloat(button.style.top)||0),e.clientX,e.clientY];
      button.setPointerCapture(e.pointerId);
    };
    button.onpointermove=e=>{
      if(!start||!button.hasPointerCapture(e.pointerId))return;
      if(Math.hypot(e.clientX-start[2],e.clientY-start[3])<5&&!button.dataset.moved)return;
      button.dataset.moved="1";
      const clamp=(n,max)=>Math.max(-max,Math.min(max,n));
      button.style.left=clamp(e.clientX-start[0],narrow.matches?14:32)+"px";
      button.style.top=narrow.matches?"0":clamp(e.clientY-start[1],Math.max(0,(branches.offsetHeight/5-46)/2))+"px";
      draw();
    };
    button.onlostpointercapture=()=>{
      start=null;
      if(!button.dataset.moved||reduced.matches)return;
      button.animate([{transform:"translateX(0)"},{transform:`translateX(${parseFloat(button.style.left)*.13}px)`},{transform:"translateX(0)"}],{duration:240,easing:"ease-out"});
      follow(260);
    };
  }
  let scroll=[0,0],previous;
  function reset(){
    for(const {button} of forks){button.style.left="";button.style.top=""}
    draw();
  }
  tree.addEventListener("dblclick",event=>{
    if(!event.target.closest(".branch,.leaves")){
      reset();
      branches.hidden=false;
      root.setAttribute("aria-expanded","true");
      forks.forEach(({button,leaves},i)=>{
        leaves.hidden=i!==1;
        button.setAttribute("aria-expanded",String(!leaves.hidden));
      });
      branches.style.gridTemplateRows="";
      draw();
    }
  });
  tree.addEventListener("keydown",event=>{if(event.key==="Escape")reset()});
  function select(id){
    syncLinks(id);
    closeChoices();
    menu.setAttribute("aria-expanded","false");
    for(const button of main.querySelectorAll("#directory button")){
      if(button.dataset.section!==id)button.removeAttribute("aria-current");
      else{
        button.setAttribute("aria-current","page");
        if(button.closest("details"))button.closest("details").open=true;
      }
    }
    const home=id==="home";
    if(!home&&article.hidden){
      previous=tree.contains(document.activeElement)?document.activeElement:null;
      scroll=[viewport.scrollLeft,viewport.scrollTop];
    }
    workspace.classList.toggle("reading",!home);
    viewport.inert=!home;
    $("#overview").hidden=$("#tour").hidden=!home;
    article.hidden=restore.hidden=home;
    article.replaceChildren();
    viewport.scrollTo(...(home?scroll:[0,0]));
    draw();
  }
  function focusHeading(){
    const heading=article.querySelector("h2");
    heading.tabIndex=-1;
    heading.focus();
    window.scrollTo(0,0);
  }
  function openReport(group,item,push=true){
    const [title,description,index]=groups[group][1][item];
    if(push)history.pushState({group,item,...studyState()},"");
    select("example");
    if(language){
      const url=new URL(studyURL("home"),location.href);
      url.searchParams.set("group",group);
      url.searchParams.set("item",item);
      language.search=url.search;
    }
    const [time,name,summary,quote]=demoCompany.rows[index];
    element("small",`${demoCompany.name} / Вымышленный пример`,article);
    element("h2",description?title:name,article);
    element("p",description||summary,article);
    element("blockquote",`«${quote}»`,article);
    element("small",`ИСТ. 0${index+1} / ${time} · ${name}`,article);
    const links=element("section","",article);
    links.className="related";
    element("h3","По этой публикации",links);
    groups.forEach(([label,entries],g)=>{
      entries.forEach(([text,,source],j)=>{
        if(g===group&&j===item)return;
        if(source===index)element("button",`${label} / ${text}`,links).onclick=()=>openReport(g,j);
      });
    });
    focusHeading();
  }
  function detectSystem(){
    const ua=navigator.userAgent;
    const platform=navigator.userAgentData?.platform||navigator.platform||"";
    if(/Android|iPhone|iPad|iPod|CrOS|Windows Phone/i.test(`${platform} ${ua}`)||
      (/Mac/i.test(platform)&&navigator.maxTouchPoints>1))return null;
    if(/^Win/i.test(platform))return "Windows";
    if(/^Mac/i.test(platform))return "macOS";
    if(/^Linux/i.test(platform))return "Linux";
    return null;
  }
  function addCopyButtons(){
    for(const pre of article.querySelectorAll("pre")){
      const wrapper=document.createElement("div");
      wrapper.className="command-row";
      pre.before(wrapper);
      wrapper.append(pre);
      const copy=element("button","Копировать",wrapper);
      copy.setAttribute("aria-label",`Копировать: ${pre.textContent}`);
      const status=element("span","",wrapper);
      status.setAttribute("role","status");
      let reset;
      copy.onclick=async()=>{
        clearTimeout(reset);
        try{
          await navigator.clipboard.writeText(pre.textContent);
          copy.textContent="Скопировано";
          status.textContent="Скопировано";
          status.className="visually-hidden";
        }catch{
          if(!pre.isConnected)return;
          window.getSelection()?.selectAllChildren(pre);
          status.className="";
          status.textContent="Текст выделен. Скопируйте его вручную.";
        }
        reset=setTimeout(()=>{
          copy.textContent="Копировать";
          status.textContent="";
        },3500);
      };
    }
  }
  function showDownloads(){
    article.append($("#download-options").content.cloneNode(true));
    const grid=article.querySelector(".install-grid");
    const desktop=grid.querySelector(".desktop-option");
    const demo=grid.querySelector(".browser-option");
    const commands=article.querySelector(".launch-commands");
    [...grid.children].forEach((card,i)=>drawPlate(card,["install","code","research"][i]));
    for(const link of grid.querySelectorAll("[data-go]")){
      link.href=studyURL(link.dataset.go);
      link.onclick=event=>{
        if(event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
        event.preventDefault();
        open(link.dataset.go);
      };
    }
    grid.querySelector(".view-screens").onclick=()=>showScreen("overview");
    grid.querySelector(".server-guide").onclick=()=>{
      commands.open=true;
      const heading=commands.querySelector("h3[tabindex]");
      heading.focus({preventScroll:true});
      heading.scrollIntoView({block:"start"});
    };
    const detected=detectSystem();
    if(!detected)grid.prepend(demo);
    const files=desktop.querySelector(".system-files");
    const macGuide=desktop.querySelector("[data-go=install]");
    const intro=desktop.querySelector("p");
    const release=JSON.parse($("#published-release").textContent);
    const assets=release?.files??[];
    const matches=assets.filter(file=>file.system===detected);
    if(detected!=="macOS"||matches.length)desktop.append(macGuide);
    if(!assets.length){
      if(detected)element("div",`Ваша система · ${detected}`,files).className="current-system";
      return;
    }
    const notes=element("a",`Что нового в ${release.version}`,article);
    notes.href=release.notes;
    notes.className="release-notes";
    grid.before(notes);
    intro.textContent=matches.length
      ?`OpenBrand ${release.version} для ${detected}. Выберите версию для своего процессора.`
      :detected?`Для ${detected} пока нет установщика. Доступны версии для других систем.`:"Выберите систему и процессор компьютера.";
    const recommended=matches.length===1?matches[0]:null;
    for(const file of [...matches,...assets.filter(file=>file.system!==detected)]){
      const link=element("a",`${file.system} · ${file.architecture}`,files);
      link.href=file.url;
      if(file===recommended){
        intro.textContent=`OpenBrand ${release.version} · ${file.architecture}`;
        link.textContent=`Скачать для ${detected}`;
        intro.after(link);
      }
    }
    element("a","Контрольные суммы SHA-256",files).href=release.checksums;
  }
  function open(id,push=true){
    const before=main.querySelector("#directory [aria-current]")?.getBoundingClientRect();
    if(push&&history.state?.section!==id)history.pushState({section:id,...studyState()},"",studyURL(id));
    select(id);
    const current=main.querySelector("#directory [aria-current]");
    if(current&&before?.height&&!narrow.matches&&!reduced.matches){
      const after=current.getBoundingClientRect();
      $("#directory .travelling-dot")?.remove();
      const dot=element("span","",$("#directory"));
      dot.className="travelling-dot";
      dot.style.left=`${after.left-main.getBoundingClientRect().left-2}px`;
      dot.style.top=`${after.top-main.getBoundingClientRect().top+18}px`;
      const travel=dot.animate([{transform:`translate(${before.left-after.left}px,${before.top-after.top}px)`},{transform:"translate(0,0)"}],{duration:285,easing:"cubic-bezier(.22,1,.36,1)"});
      travel.onfinish=travel.oncancel=()=>dot.remove();
    }
    if(id==="home"){
      (previous||$("h1")).focus();
      previous=null;
      return;
    }
    if(studySteps.includes(id)){
      renderStudy(article,id,open,syncLinks);
    }else if(id==="guide"){
      article.append($("#first-project").content.cloneNode(true));
      for(const button of article.querySelectorAll("[data-screen]")){
        button.onclick=()=>showScreen(button.dataset.screen);
      }
    }else if(sections[id]){
      const [title,...paragraphs]=sections[id];
      element("h2",title,article);
      paragraphs.forEach(text=>element("p",text,article));
    }else{
      for(const node of document.getElementById(id).children){
        if(node.matches("button,small"))continue;
        const copy=node.cloneNode(true);
        copy.removeAttribute("id");
        article.append(copy);
      }
    }
    if(id==="downloads")showDownloads();
    else if(!studySteps.includes(id))drawPlate(article,id);
    if(id==="docs"||id==="guide"){
      const lang=document.documentElement.lang;
      const guide=element("a","Руководство на GitHub",article);
      guide.href=`https://github.com/NESHTAT/openbrand/blob/main/docs/guide.${lang}.md`;
    }
    if(id==="downloads"||id==="install")addCopyButtons();
    if(id==="code"||id==="about"){
      const link=$(".product-links .github-link").cloneNode(false);
      link.textContent="OpenBrand на GitHub";
      link.classList.add("org-link");
      article.append(link);
    }
    const related={docs:["research","install","guide","code"],guide:["install","research"],source:["install"],
      code:["downloads","docs"],about:["research","docs"]};
    for(const next of related[id]??[]){
      const label={install:"Установка на macOS",guide:"Первый проект",research:"Пройти демо"}[next]??$(`[data-section="${next}"]`).textContent;
      element("button",label,article).onclick=()=>open(next);
    }
    focusHeading();
  }
  main.querySelectorAll("[data-section]").forEach(button=>button.onclick=()=>open(button.dataset.section));
  const sectionLinks=document.querySelectorAll('a[href^="?section="]');
  function syncLinks(id){
    if(language&&id!=="example")language.search=new URL(studyURL(id),location.href).search;
    for(const link of sectionLinks){
      link.href=studyURL(link.dataset.destination);
      if(link.dataset.destination===id)link.setAttribute("aria-current","page");
      else link.removeAttribute("aria-current");
    }
  }
  sectionLinks.forEach(link=>{
    link.dataset.destination=new URL(link.href).searchParams.get("section");
    link.onclick=event=>{
      if(event.metaKey||event.ctrlKey||event.shiftKey||event.altKey||event.button!==0)return;
      event.preventDefault();
      open(link.dataset.destination);
    };
  });
  restore.onclick=()=>open("home");
  $(".brand").addEventListener("click",event=>{
    event.preventDefault();
    previous=null;
    open("home");
    window.scrollTo(0,0);
  });
  function changeCompany(id){
    const company=companies.find(c=>c.id===id)||companies[0];
    picker.textContent=company.name;
    picker.setAttribute("aria-label",`Выбрать вымышленную компанию: ${company.name}`);
    choices.forEach((option,index)=>option.setAttribute("aria-selected",String(companies[index]===company)));
    if(company===demoCompany)return;
    demoCompany=company;
    previous=null;
    groups=company===companies[0]?vectorGroups:companyGroups(company);
    $(".map-note span").textContent=company.event;
    root.textContent=company.name;
    root.setAttribute("aria-label",company.name);
    branches.hidden=false;
    root.setAttribute("aria-expanded","true");
    forks.forEach(({button,leaves},i)=>{
      button.textContent=groups[i][0];
      populate(leaves,i);
    });
    if(forks.every(f=>f.leaves.hidden))forks[1].button.click();
    reset();
  }
  function restorePage(state,initial=false){
    changeCompany(state?.company);
    restoreStudy(state);
    if(Number.isInteger(state?.group)&&Number.isInteger(state.item)&&groups[state.group]?.[1][state.item]){
      openReport(state.group,state.item,false);
    }else if([...main.querySelectorAll("#directory button")].some(b=>b.dataset.section===state?.section)){
      if(initial&&state.section==="home")select("home");
      else open(state.section,false);
    }else{
      history.replaceState({section:"home",...studyState()},"");
      select("home");
    }
  }
  window.addEventListener("popstate",({state})=>restorePage(state));
  menu.onclick=()=>menu.setAttribute("aria-expanded",String(menu.getAttribute("aria-expanded")!=="true"));
  document.addEventListener("keydown",event=>{
    if(event.key!=="Escape"||preview.open)return;
    if(menu.getAttribute("aria-expanded")==="true"){menu.click();menu.focus()}
    else if(!article.hidden)open("home");
  });
  narrow.addEventListener("change",reset);
  viewport.addEventListener("transitionend",draw);
  new ResizeObserver(draw).observe(tree);
  document.fonts.ready.then(draw);
  const query=new URLSearchParams(location.search);
  const entry=query.get("section")||"home";
  if(!history.state&&[...main.querySelectorAll("#directory button")].some(b=>b.dataset.section===entry)){
    changeCompany(query.get("company"));
    restoreStudy({studyLimit:Number(query.get("limit")),studySource:Number(query.get("source")),
      studyPeriod:Number(query.get("period"))});
    const group=Number(query.get("group")),item=Number(query.get("item"));
    if(entry==="home"&&query.has("group")&&query.has("item")&&Number.isInteger(group)&&Number.isInteger(item)&&groups[group]?.[1][item]){
      history.replaceState({group,item,...studyState()},"");
    }else history.replaceState({section:entry,...studyState()},"",studyURL(entry));
  }
  restorePage(history.state,true);
  const name=root.textContent;
  root.setAttribute("aria-label",name);
  if(!reduced.matches){
    const start=performance.now();
    function decode(now){
      if(name!==demoCompany.name)return;
      const n=reduced.matches?name.length:Math.floor((now-start)/52);
      root.textContent=Array.from(name,(c,i)=>i<n||c===" "?c:"01·/+×"[(i+n)%6]).join("");
      draw();
      if(n<name.length)requestAnimationFrame(decode);
    }
    requestAnimationFrame(decode);
  }
  reset();
}
