import {useEffect,useRef,useState} from "react";

// Keep only the estimate in React state. This is a hint, not a password policy.
export default function PasswordMeter({name}:{name:string}){
  const ref=useRef<HTMLDivElement>(null);
  const [score,setScore]=useState(0);
  useEffect(()=>{
    const form=ref.current?.closest("form");
    const input=form?.elements.namedItem(name);
    if(!form||!(input instanceof HTMLInputElement))return;
    function update(){
      const chars=Array.from((input as HTMLInputElement).value.trim());
      const distinct=new Set(chars).size;
      setScore(!chars.length?0:chars.length<14||distinct<7?1:chars.length>=20&&distinct>=12?3:2);
    }
    const clear=()=>setScore(0);
    update();
    input.addEventListener("input",update);
    form.addEventListener("reset",clear);
    return ()=>{input.removeEventListener("input",update);form.removeEventListener("reset",clear)};
  },[name]);
  return <div ref={ref} className="password-meter" role="status">
    <span className="strength-bars" aria-hidden="true">
      {[1,2,3].map(step=><i key={step} data-filled={step<=score}/>)}
    </span>
    {score>0?`Примерная надёжность: ${["","низкая","средняя","высокая"][score]}`:"Надёжность пароля"}
  </div>;
}
