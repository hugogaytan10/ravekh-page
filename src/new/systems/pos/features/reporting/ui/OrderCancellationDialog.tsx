import {useEffect,useMemo,useRef,useState} from "react";
import {FetchHttpClient} from "../../../../../core/api/FetchHttpClient";
import {getPosApiBaseUrl} from "../../../shared/config/posEnv";
import {LoadingSkeleton} from "../../../../../core/ui/LoadingSkeleton";
import "./OrderCancellationDialog.css";
type Info={orderId:number;branchId:number;status:string;total:number;currency:string;canCancel:boolean;unavailableReason:string|null;cancellation:null|{requestedName:string;authorizedName:string;authorizedRole:string;reason:string;cancelledAt:string;refundAmount:number;refundStatus:string}};
export function OrderCancellationDialog({orderId,token,onClose,onCancelled}:{orderId:number;token:string;onClose:()=>void;onCancelled:()=>void}) {
 const api=useMemo(()=>new FetchHttpClient(getPosApiBaseUrl()),[]),dialog=useRef<HTMLDialogElement>(null),inFlight=useRef(false);
 const [info,setInfo]=useState<Info|null>(null),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [email,setEmail]=useState(''),[password,setPassword]=useState(''),[reason,setReason]=useState(''),[notice,setNotice]=useState('');
 useEffect(()=>{dialog.current?.showModal();return()=>dialog.current?.close();},[]);
 useEffect(()=>{
  let active=true;setLoading(true);
  api.request<Info>({path:`orders/${orderId}/cancellation-info`,method:'POST',token,skipBranchHeader:true,body:{}}).then(value=>{if(active)setInfo(value);}).catch(cause=>{if(active)setError(cause instanceof Error?cause.message:'No se pudo consultar la venta.');}).finally(()=>{if(active)setLoading(false);});
  return()=>{active=false;};
 },[api,orderId,token]);
 const cancel=async()=>{
  if(inFlight.current||!info?.canCancel)return;
  if(reason.trim().length<3){setError('Indica un motivo de al menos 3 caracteres.');return;}
  inFlight.current=true;setBusy(true);setError('');
  try {
   await api.request({path:`orders/${orderId}/cancel`,method:'POST',token,branchId:info.branchId,body:{reason:reason.trim(),approval:{email:email.trim(),password}}});
   setInfo(value=>value?{...value,status:'CANCELADO',canCancel:false}:null);setNotice('Venta cancelada. Se devolvió el inventario y se guardó la autorización.');setEmail('');setReason('');onCancelled();
   const updated=await api.request<Info>({path:`orders/${orderId}/cancellation-info`,method:'POST',token,skipBranchHeader:true,body:{}});setInfo(updated);
  }catch(cause){
   setError(cause instanceof Error?cause.message:'No se pudo confirmar la cancelación.');
   try {const updated=await api.request<Info>({path:`orders/${orderId}/cancellation-info`,method:'POST',token,skipBranchHeader:true,body:{}});setInfo(updated);if(updated.cancellation)onCancelled();}catch{}
  }finally {setPassword('');inFlight.current=false;setBusy(false);}
 };
 return <dialog className="pos-order-cancel" ref={dialog} aria-labelledby="cancel-sale-title" onCancel={event=>{event.preventDefault();if(!inFlight.current)onClose();}}>
  <h2 id="cancel-sale-title">Cancelación de venta #{orderId}</h2>
  {loading&&<LoadingSkeleton variant="inline" label="Consultando venta"/>}
  {notice&&<p role="status">{notice}</p>}
  {error&&<p role="alert" className="pos-order-cancel__error">{error}</p>}
  {info?.cancellation?<section>
   <strong>Venta cancelada</strong><p>{new Date(info.cancellation.cancelledAt).toLocaleString('es-MX')}</p>
   <p>Solicitó: {info.cancellation.requestedName}</p><p>Autorizó: {info.cancellation.authorizedName} ({info.cancellation.authorizedRole==='ADMINISTRADOR'?'Dueño':'Gerente'})</p><p>Motivo: {info.cancellation.reason}</p>
  </section>:info?.canCancel?<form onSubmit={event=>{event.preventDefault();void cancel();}}>
   <p>Se devolverán los productos al inventario y se ajustarán los reportes y el corte. La devolución del dinero en efectivo o por medios externos se realiza manualmente; esta opción no mueve ese dinero.</p>
   <p>Total: <strong>{Number(info.total).toFixed(2)} {info.currency}</strong></p>
   <label>Motivo de cancelación<textarea required minLength={3} maxLength={500} value={reason} onChange={event=>setReason(event.target.value)} disabled={busy}/></label>
   <h3>Autorización del dueño o gerente</h3>
   <label>Correo de quien autoriza<input type="email" required maxLength={254} autoComplete="off" value={email} onChange={event=>setEmail(event.target.value)} disabled={busy}/></label>
   <label>Contraseña de quien autoriza<input type="password" required maxLength={256} autoComplete="off" value={password} onChange={event=>setPassword(event.target.value)} disabled={busy}/></label>
   <p>Quedarán registrados quién solicitó y quién autorizó la cancelación, incluso si son la misma persona.</p>
   <button type="submit" className="pos-order-cancel__confirm" disabled={busy}>{busy?'Validando autorización…':'Autorizar y cancelar venta'}</button>
  </form>:!loading&&<p>{info?.unavailableReason}</p>}
  <button type="button" disabled={busy} onClick={onClose}>{info?.canCancel?'Conservar venta':'Cerrar'}</button>
 </dialog>;
}

export function OrderCancellationHistory({token,revision,onSelect}:{token:string;revision:number;onSelect:(orderId:number)=>void}) {
 const [open,setOpen]=useState(false),[rows,setRows]=useState<Array<{orderId:number;requestedName:string;authorizedName:string;reason:string;cancelledAt:string}>|null>(null),[error,setError]=useState('');
 const api=useMemo(()=>new FetchHttpClient(getPosApiBaseUrl()),[]);
 useEffect(()=>{
  if(!open)return;let active=true;setRows(null);setError('');
  api.request<Array<{orderId:number;requestedName:string;authorizedName:string;reason:string;cancelledAt:string}>>({path:'order-cancellations/history',method:'POST',token,skipBranchHeader:true,body:{}}).then(value=>{if(active)setRows(value);}).catch(cause=>{if(active)setError(cause instanceof Error?cause.message:'No se pudo consultar el historial.');});
  return()=>{active=false;};
 },[api,token,revision,open]);
 return <article className="pos-v2-reporting__card is-full"><button type="button" aria-expanded={open} onClick={()=>setOpen(value=>!value)}>Cancelaciones autorizadas {open?'−':'+'}</button>
  {open&&<><p>Últimas 50 cancelaciones, independientemente del periodo del reporte.</p>{!rows&&!error&&<LoadingSkeleton variant="inline" label="Consultando cancelaciones"/>}{error&&<p role="alert">{error}</p>}{rows?.length===0&&<p>No hay cancelaciones registradas.</p>}<ul>{rows?.map(row=><li key={row.orderId}><button type="button" onClick={()=>onSelect(Number(row.orderId))}>Venta #{row.orderId}</button><p>{new Date(row.cancelledAt).toLocaleString('es-MX')} · Solicitó: {row.requestedName} · Autorizó: {row.authorizedName}</p><p>{row.reason}</p></li>)}</ul></>}
 </article>;
}
