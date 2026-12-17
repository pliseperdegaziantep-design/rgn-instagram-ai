// Tek rollü kurulum: 041–044 de olağan başlangıç migration'larıyla birlikte uygulanır.
export function sharedMigration(name:string){
  return name.endsWith('.sql');
}
// Bu dört dosya başarısız olursa çekirdek uygulama açılmaya devam eder; Instagram bölümü kapalı kalır.
const instagramFiles=new Set(['041_instagram_method.sql','042_ig_review.sql','043_ig_recovery.sql','044_ig_control.sql']);
export const optionalMigration=(name:string)=>instagramFiles.has(name);

// JSON projection is compatible with core installations lacking optional columns.
export function isLegacyRun(row:{id:string;workspace_id:string;request:string|null}|null,
    ws:string,id:string){
  return !!row&&row.workspace_id===ws&&row.id===id&&row.request===null;
}
export const legacyRunSql=`SELECT id,workspace_id,to_jsonb(r)->>'ig_request' AS request
  FROM content_idea_runs r WHERE workspace_id=$1 AND id=$2`;
export function isLegacyIdea(row:any){
  return !!row&&row.source!=='ppg_ig11'&&row.ig_plan==null&&row.ig_slot==null
    &&row.status!=='ig_draft'&&row.status!=='ig_planned';
}

export async function instagramReady(read:(sql:string)=>Promise<any>){
  try{
    const state=await read('SELECT ig_guard.ready(current_user::regrole::oid) AS ready');
    return state?.ready===true;
  }catch{return false;}
}
