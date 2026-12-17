export function extract(text:string) {
  const raw=text.trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,'');
  try {
    const rows=JSON.parse(raw);
    if(Array.isArray(rows))return rows;
  } catch { /* Kesilmiş dizide yalnız kapanmış bağımsız nesneleri kurtar. */ }
  if(!raw.startsWith('['))return [];
  const rows:unknown[]=[];
  let quoted=false,escaped=false,start=-1,depth=0;
  for(let i=1;i<raw.length && rows.length<3;i++){
    const c=raw[i];
    if(quoted){ if(escaped)escaped=false; else if(c==='\\')escaped=true; else if(c==='"')quoted=false; continue; }
    if(c==='"'){quoted=true;continue;}
    if(c==='{'){ if(!depth)start=i; depth++; }
    else if(c==='}' && --depth===0){
      try{rows.push(JSON.parse(raw.slice(start,i+1)));}catch{break;}
    }else if(!depth && !/[\s,]/.test(c))break;
  }
  return rows;
}
export function gaps(slots:number[]){return [1,2,3].filter(n=>!slots.includes(n));}

