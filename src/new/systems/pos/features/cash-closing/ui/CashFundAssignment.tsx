import {useEffect,useRef,useState} from "react";
import {FetchHttpClient} from "../../../../../core/api/FetchHttpClient";
import {getPosApiBaseUrl} from "../../../shared/config/posEnv";
import {readPosSessionSnapshot,resolvePosOperatorRole} from "../../../shared/config/posSession";
import {readActivePosBranchId} from "../../../shared/config/posBranch";

export function CashFundAssignment({employeeId,branchId,disabled,onAssigned}:{employeeId:number;branchId:number;disabled:boolean;onAssigned:()=>unknown}) {
  const {token}=readPosSessionSnapshot();
  const role=resolvePosOperatorRole(token);
  const [amount,setAmount]=useState("");
  const [busy,setBusy]=useState(false);
  const [assigned,setAssigned]=useState(false);
  const [notice,setNotice]=useState("");
  const [noticeKind,setNoticeKind]=useState<"error"|"success"|null>(null);
  const inFlight=useRef(false);
  const live=useRef(true);
  useEffect(()=>{live.current=true;return()=>{live.current=false;};},[]);
  const permitted=role==="admin"||role==="manager";
  const assign=async()=> {
    if(!permitted||disabled||inFlight.current||assigned)return;
    const value=Number(amount.trim().replace(",","."));
    if(!amount.trim()||!Number.isFinite(value)||value<0||value>9999999999.99||Math.abs(value*100-Math.round(value*100))>0.0001){setNoticeKind("error");setNotice("Indica un importe válido, con hasta dos decimales. Puede ser cero.");return;}
    inFlight.current=true;setBusy(true);setNotice("");setNoticeKind(null);
    try {
      await new FetchHttpClient(getPosApiBaseUrl()).request({path:"employee-attendance/team/"+employeeId+"/cash-fund",method:"POST",token,branchId,body:{openingCash:value}});
      if(!live.current||readActivePosBranchId()!==branchId)return;
      setAssigned(true);setNoticeKind("success");setNotice("Fondo asignado a la jornada del empleado.");await onAssigned();
    }catch(error){if(live.current){setNoticeKind("error");setNotice(error instanceof Error?error.message:"No se pudo confirmar el fondo. Consulta la caja antes de reintentar.");}}
    finally{inFlight.current=false;if(live.current)setBusy(false);}
  };
  if(!permitted)return null;
  return <section className="pos-v2-cash-closing__card">
    <h3>Asignar fondo inicial</h3>
    <p>Para la jornada activa del empleado seleccionado. Solo se asigna una vez.</p>
    {!assigned&&<><label>Fondo a asignar al empleado<input aria-label="Fondo a asignar al empleado" inputMode="decimal" value={amount} onChange={event=>setAmount(event.target.value)} disabled={disabled||busy}/></label>
    <button type="button" disabled={disabled||busy} onClick={()=>void assign()}>{busy?"Asignando…":"Asignar fondo al empleado"}</button></>}
    {notice&&<p role={noticeKind==="error"?"alert":"status"} className={noticeKind==="error"?"pos-v2-cash-closing__error":"pos-v2-cash-closing__toast"}>{notice}</p>}
  </section>;
}
