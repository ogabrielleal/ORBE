// Identity and confirmed attachment IDs are retained for the same in-memory submission attempt.
export type IntakeAttempt<D extends object,F>={key:string;draft:D;files:readonly F[];documentIds:(string|undefined)[]};
export function beginIntakeAttempt<D extends object,F>(draft:D,files:readonly F[],makeKey=()=>crypto.randomUUID()):IntakeAttempt<D,F>{
  return {key:makeKey(),draft:{...draft},files:[...files],documentIds:[]};
}
export async function uploadIntakeFiles<D extends object,F>(attempt:IntakeAttempt<D,F>,upload:(file:F)=>Promise<{id:string}>):Promise<string[]>{
  for(let i=0;i<attempt.files.length;i++){
    if(attempt.documentIds[i])continue;
    const uploaded=await upload(attempt.files[i]!);
    if(!uploaded.id)throw new Error("Upload completed without a document identifier.");
    attempt.documentIds[i]=uploaded.id;
  }
  return attempt.documentIds.map(id=>id!);
}
