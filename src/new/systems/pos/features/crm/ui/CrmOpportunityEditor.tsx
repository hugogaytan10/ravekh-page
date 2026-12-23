import {SkeletonRows, SkeletonText} from '../../../../../core/ui/LayoutSkeleton';

import {useEffect,useRef,useState} from "react";
import type {CrmWebApi,CrmOpportunity} from "../api/CrmWebApi";
const labels={OPEN:"Abierta",WON:"Ganada",LOST:"Perdida"};
export function CrmOpportunityEditor({id,api,onChanged,onClose}:{id:number;api:CrmWebApi;onChanged:()=>void;onClose:()=>void}){
  const [record,setRecord]=useState<CrmOpportunity|null>(null);
  const [stages,setStages]=useState<Array<{Id:number;Name:string}>>([]);
  const [stage,setStage]=useState("");
  const [reason,setReason]=useState("");
  const [loading,setLoading]=useState(true);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [reload,setReload]=useState(0);
  const generation=useRef(0);
  const pending=useRef(false);
  const adopt=(value:CrmOpportunity)=>{setRecord(value);setStage(String(value.Stage_Id));setReason(value.Loss_Reason||"");};
  useEffect(()=>{
    const request=++generation.current;setRecord(null);setLoading(true);setSaving(false);setError("");setNotice("");
    void (async()=>{try{
      const value=await api.opportunity(id);
      const options=await api.stages(Number(value.Pipeline_Id));
      if(request===generation.current){adopt(value);setStages(options);}
    }catch{if(request===generation.current)setError("No se pudo consultar la oportunidad. Intenta nuevamente.");}
    finally{if(request===generation.current)setLoading(false);}})();
    return()=>{generation.current++;};
  },[api,id,reload]);
  const save=async(body:{Stage_Id?:number;Status?:CrmOpportunity["Status"];Loss_Reason?:string})=>{
    if(!record||loading||pending.current)return;
    const request=generation.current;pending.current=true;setSaving(true);setError("");setNotice("");
    try{
      const value=await api.updateOpportunity(id,{...body,Expected_Status:record.Status,Expected_Stage_Id:Number(record.Stage_Id)});
      if(request===generation.current){adopt(value);setNotice("Oportunidad actualizada.");onChanged();}
    }catch{
      if(request===generation.current)setError("No se guardó el cambio. Vuelve a consultar la oportunidad antes de intentarlo nuevamente.");
    }finally{pending.current=false;if(request===generation.current)setSaving(false);}
  };
  return <section className="rvk-crm__opportunity-editor" aria-label="Administrar oportunidad">
    <div className="rvk-crm__section-header"><h4>{record?.Title||"Oportunidad"}</h4><button type="button" disabled={saving} onClick={onClose}>Cerrar detalle</button></div>
    {loading&&<SkeletonRows count={1} label="Consultando oportunidad…">
        <div>
          <p>
            <SkeletonText />
          </p>
          <p>
            <SkeletonText />
          </p>
          <p>
            <SkeletonText />
          </p>
          <p>
            <SkeletonText />
          </p>
          <label>
            <SkeletonText />
            <select disabled />
          </label>
          <button disabled type="button">
            <SkeletonText />
          </button>
        </div>
      </SkeletonRows>}
    {error&&<div role="alert"><p>{error}</p><button type="button" disabled={saving} onClick={()=>setReload(value=>value+1)}>Volver a consultar</button></div>}
    {notice&&<p role="status">{notice}</p>}
    {record&&<>
      <p>Estado: <strong>{labels[record.Status]}</strong></p>
      {record.Contact_Name&&<p>Cliente: {record.Contact_Name}</p>}
      {record.Owner_Name&&<p>Responsable: {record.Owner_Name}</p>}
      <p>Proceso: {record.Pipeline_Name||"Proceso de venta"}</p>
      <p>Etapa actual: {record.Stage_Name||"Sin nombre"}</p>
      <label>Etapa<select aria-label="Etapa de la oportunidad" value={stage} disabled={saving||!!error} onChange={event=>setStage(event.target.value)}>{stages.map(option=><option key={option.Id} value={option.Id}>{option.Name}</option>)}</select></label>
      <button type="button" disabled={saving||!!error||!stage||stage===String(record.Stage_Id)} onClick={()=>void save({Stage_Id:Number(stage)})}>Guardar etapa</button>
      {record.Status==="OPEN"?<>
        <button type="button" disabled={saving||!!error} onClick={()=>void save({Status:"WON"})}>Marcar como ganada</button>
        <label>Motivo de pérdida (opcional)<textarea aria-label="Motivo de pérdida" maxLength={255} value={reason} disabled={saving} onChange={event=>setReason(event.target.value)}/></label>
        <button type="button" disabled={saving||!!error} onClick={()=>void save({Status:"LOST",Loss_Reason:reason.trim()})}>Marcar como perdida</button>
      </>:<>
        {record.Status==="LOST"&&record.Loss_Reason&&<p>Motivo: {record.Loss_Reason}</p>}
        {record.Closed_At&&<p>Fecha de cierre: {record.Closed_At}</p>}
        <button type="button" disabled={saving||!!error} onClick={()=>void save({Status:"OPEN"})}>Reabrir oportunidad</button>
      </>}
    </>}
    {saving&&<p role="status">Guardando oportunidad…</p>}
  </section>;
}
