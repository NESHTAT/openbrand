import ProjectFolder from "./ProjectFolder";

const blue="var(--app-accent)";
const tint="var(--app-active)";
const paper="var(--app-paper)";

function Block({x,y,r,h,accent=false}:{x:number;y:number;r:number;h:number;accent?:boolean}){
  return <g transform={`translate(${x} ${y})`} stroke={accent?blue:"currentColor"}>
    <path d={`M${-r} 0l${r} ${r/2} ${r} ${-r/2}v${h}l${-r} ${r/2} ${-r} ${-r/2}Z`}
      fill={accent?blue:paper}/>
    <path d={`M0 ${r/2}l${r} ${-r/2}v${h}l${-r} ${r/2}Z`} fill={accent?paper:"currentColor"} opacity=".12"/>
    <path d={`M${-r} 0l${r} ${-r/2} ${r} ${r/2} ${-r} ${r/2}Z`} fill={accent?tint:paper}/>
  </g>;
}

function Sheet({x,y,accent=false}:{x:number;y:number;accent?:boolean}){
  return <g transform={`translate(${x} ${y}) skewY(26.565)`}>
    <path d="M0 0h32l10 10v42H0ZM32 0v10h10" stroke={accent?blue:"currentColor"} fill={accent?tint:paper}/>
    <path d="M8 16h24M8 23h18M8 30h25M8 37h13" stroke={accent?blue:"currentColor"}/>
  </g>;
}

function Instrument({path}:{path:string}){
  switch(path){
    case "/dashboard":return <>
      <path d="M68 86l12-48 12 48M73 68l14 10M87 68 73 78" />
      <circle cx="80" cy="38" r="5" fill={blue} stroke={blue}/>
      {[13,23,33].map(r=><path className="radio-ring" key={r} fill="none" stroke={blue} strokeWidth="2.6"
        d={`M${80-r*.7} ${38-r*.7}a${r} ${r} 0 0 0 0 ${r*1.4}M${80+r*.7} ${38-r*.7}a${r} ${r} 0 0 1 0 ${r*1.4}`}/>)}
    </>;
    case "/objects":return <>
      <Block x={80} y={46} r={32} h={34}/>
      <path d="M48 46l32 16 32-16M80 62v34" fill="none"/>
      <path className="plate-target" d="M80 17v12M35 39l11 6M125 39l-11 6M35 88l11-6M125 88l-11-6" stroke={blue} strokeWidth="3"/>
      <path d="M70 46l10-5 10 5-10 5z" fill={blue} stroke={blue}/>
    </>;
    case "/mentions":return <><Sheet x={76} y={14}/><Sheet x={60} y={22} accent/><Sheet x={44} y={30}/></>;
    case "/sources":return <>
      {[0,1,2].map(n=><g key={n} transform={`translate(80 ${69-19*n})`}>
        <path d="M-32 0v14a32 13 0 0 0 64 0V0" fill={n===1?blue:paper}/>
        <ellipse rx="32" ry="13" fill={n===1?tint:paper}/>
        <path d="M-22 16l8 3" stroke={n===1?paper:blue} strokeWidth="3"/>
      </g>)}
      <ellipse className="plate-target" cx="80" cy="31" rx="15" ry="6" stroke={blue}/>
    </>;
    case "/queries":return <>
      <Sheet x={52} y={21}/>
      <g className="plate-lens">
        <path d="M99 62l21 24" stroke={blue} strokeWidth="8"/>
        <circle cx="87" cy="49" r="20" stroke={blue} strokeWidth="4" fillOpacity=".75"/>
        <path d="M75 45h24M75 53h15" stroke={blue} strokeWidth="2.5"/>
      </g>
    </>;
    case "/strategy":return <>
      {[0,1,2].map(i=><Block key={i} x={80} y={74-20*i} r={39} h={5} accent={i===1}/>)}
      <path className="plate-trace" pathLength="1" d="M59 34l14-7 14 7 12-6" fill="none" stroke={blue} strokeWidth="3"/>
    </>;
    case "/analytics":return <>
      <Block x={91} y={32} r={16} h={40}/>
      <Block x={57} y={50} r={16} h={29}/>
      <Block x={82} y={61} r={16} h={30} accent/>
      <path className="plate-trace" pathLength="1" d="M46 34l22-11 9 4 25-13" stroke={blue} strokeWidth="2.5" fill="none"/>
    </>;
    case "/incidents":return <>
      <ellipse cx="80" cy="80" rx="34" ry="15"/>
      <ellipse className="plate-target" cx="80" cy="80" rx="23" ry="10" stroke={blue}/>
      <path d="M80 82V18M81 19l37 9-37 16" stroke={blue} fill={tint} strokeWidth="2.6"/>
    </>;
    case "/competitors":return <>
      <Block x={61} y={42} r={18} h={36}/>
      <Block x={99} y={42} r={18} h={36} accent/>
      <path className="plate-compare" d="M45 25l35-17 35 17" stroke={blue} strokeDasharray="4 4" fill="none"/>
    </>;
    case "/assistant":return <>
      <Block x={80} y={62} r={38} h={12}/>
      <Block x={80} y={37} r={22} h={23} accent/>
      <path d="M39 54l17-9M39 64l17-9M121 54l-17-9M121 64l-17-9M72 84v12M80 88v12M88 84v12" fill="none"/>
      <path className="plate-target" d="M70 37l10-5 10 5-10 5z" stroke={blue}/>
    </>;
    case "/reports":return <>
      <Sheet x={70} y={14} accent/><Sheet x={52} y={23}/>
      <path d="M84 55l18-9v38l-9-2-9 10z" fill={blue} stroke={blue}/>
    </>;
    case "/runs":return <>
      <path d="M50 54l20-4v36L50 90Z"/>
      <circle cx="84" cy="49" r="33" fill={tint}/>
      <circle cx="77" cy="52" r="33"/>
      <path d="M77 26v6M51 52h6M97 52h6M77 72v6"/>
      <path className="plate-clock" d="M77 37v15l15 8" stroke={blue} strokeWidth="4" fill="none"/>
    </>;
    case "/settings":return <>
      <Block x={80} y={62} r={44} h={13}/>
      {[0,1,2].map(i=><g key={i} transform={`translate(${53+14*i} ${62+7*i})`}>
        <path d="M0 0l27-14"/>
        <g className="plate-slider"><Block x={[8,21,13][i]} y={[-16,-22,-18][i]} r={8} h={12} accent={i===1}/></g>
      </g>)}
    </>;
    case "/admin":return <>
      <path className="plate-lock" d="M60 56V36a20 20 0 0 1 40 0v20" stroke={blue} fill="none" strokeWidth="6"/>
      <Block x={80} y={56} r={36} h={24}/>
      <path d="M62 75v8" strokeWidth="4" stroke={blue}/>
      <circle cx="62" cy="74" r="3" fill={blue} stroke={blue}/>
    </>;
    default:return null;
  }
}

export default function SectionPlate({path}:{path:string}){
  return <div className="section-plate" data-plate={path.slice(1)} aria-hidden="true">
    {path==="/projects"?<ProjectFolder/>:
      <svg viewBox="0 0 160 120" focusable="false" stroke="currentColor"
        strokeWidth="1.7" fill={paper} strokeLinejoin="round" strokeLinecap="round">
        <path d="M6 80l74-37 74 37-74 37ZM80 4v112" fill="none" opacity=".3" strokeDasharray="3 5"/>
        <Block x={80} y={79} r={56} h={5}/>
        <g className="plate-object"><Instrument path={path}/></g>
      </svg>}
  </div>;
}
