// A folder represents a project, not an inferred industry or a data count.
export default function ProjectFolder(){
  return <svg className="project-folder" aria-hidden="true" focusable="false"
    viewBox="0 0 180 140" fill="var(--app-paper)" stroke="currentColor"
    strokeWidth="1.4" strokeLinejoin="round">
    <path d="M12 95l83-42 73 37-83 42zM90 8v126" fill="none" strokeDasharray="3 4" opacity=".24"/>
    <path d="M34 55l55-28 60 30v39l-55 28-60-30z"/>
    <path d="M34 55l60 30 55-28M94 85v39" fill="none"/>
    <g className="folder-sheets">
      {[0,1,2].map(n=><g key={n} transform={`translate(${82-17*n} ${22+n*9}) skewY(26.565)`}>
        <path d="M0 0h8v-6h19l6 6h21v49H0Z" fill={n===1?"var(--folder-tab,var(--app-accent))":"var(--app-paper)"}/>
        <path d="M7 10h32M7 16h22" stroke={n===1?"var(--app-paper)":"currentColor"}/>
      </g>)}
    </g>
    <path d="M34 55l60 30 55-28v39l-55 28-60-30z"/>
    <path d="M94 85v39M50 74l28 14v10L50 84Z"/>
    <path d="M56 82l15 7" stroke="var(--folder-tab,var(--app-accent))" strokeWidth="2.5"/>
  </svg>;
}
