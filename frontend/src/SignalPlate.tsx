// A wireframe reflector, drawn in the local coordinates of its tilted aperture.
export default function SignalPlate(){
  return <svg className="signal-plate" viewBox="0 0 600 600" aria-hidden="true" fill="none" stroke="currentColor">
    <g opacity=".38" strokeDasharray="3 6">
      <circle cx="300" cy="300" r="248"/>
      <path d="M30 300H570M300 30V570M65 552 530 42"/>
    </g>
    <g strokeWidth="1.5">
      {[52,548].map(x=><path key={x} d={`M${x-7} 300h14m-7-7v14`}/>)}
      <path d="M293 52h14m-7-7v14M293 548h14m-7-7v14"/>
    </g>
    <g transform="translate(245 471)">
      {[174,137,104].map(r=><ellipse key={r} rx={r} ry={r*.29} opacity=".42"/>)}
      <g fill="var(--blueprint)">
        <path d="M-78 0v12a78 23 0 0 0 156 0V0"/>
        <ellipse rx="78" ry="23"/>
        <path d="M-57 0 -26-113H26L57 0Q0 28-57 0Z"/>
        <path d="M-40 6 -19-94 1 13 19-94 40 6M-32-37 33-61M-33-61 32-37"/>
        <circle cy="-111" r="34"/><circle cy="-111" r="23"/>
      </g>
    </g>
    <g transform="translate(305 255) rotate(34)">
      <path d="M-184 0C-145 170 145 170 184 0" fill="var(--blueprint)" strokeWidth="2"/>
      {Array.from({length:17},(_,i)=>{
        const x=(i-8)*23;
        return <path key={i} d={`M${x} 0 Q${x*.85} 108 ${x*.17} 125`} opacity=".55"/>;
      })}
      <ellipse rx="184" ry="65" fill="var(--blueprint)" strokeWidth="2"/>
      {[.22,.42,.6,.75,.87,.96].map(k=><ellipse key={k} rx={184*k} ry={65*k} opacity=".68"/>)}
      {Array.from({length:18},(_,i)=>{
        const a=i*Math.PI/18,x=184*Math.cos(a),y=65*Math.sin(a);
        return <path key={i} d={`M${x} ${y}L${-x} ${-y}`} opacity=".5"/>;
      })}
      <g className="signal-waves" strokeWidth="2" strokeLinecap="round">
        {[96,139,182].map(r=><path key={r} d={`M${-r*.64} ${-r*.768}A${r} ${r} 0 0 1 ${r*.64} ${-r*.768}`}/>)}
      </g>
    </g>
  </svg>;
}
