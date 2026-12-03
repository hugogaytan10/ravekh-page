import {LoadingSkeleton} from "../../../../../core/ui/LoadingSkeleton";
import {FeatureUnlockModal} from '../../../shared/ui/FeatureUnlockModal';
import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { FetchHttpClient } from "../../../../../core/api/FetchHttpClient";
import { PosBranchApi, PosBranchEmployee, initialBranchCopyOptions } from "../../../shared/api/PosBranchApi";
import { getPosApiBaseUrl } from "../../../shared/config/posEnv";
import { persistPosBranch, PosBranch, readActivePosBranchId } from "../../../shared/config/posBranch";
import { readPosSessionSnapshot, resolvePosOperatorRole } from "../../../shared/config/posSession";
import { PosV2Shell } from "../../../shared/ui/PosV2Shell";
import "./PosV2BranchesPage.css";
import {BranchCopyOptions, type BranchCopyNextStep} from "./BranchCopyOptions";

type EmployeeOption = { Id?: number; Name?: string; LastName?: string; Email?: string; Role?: string };
type BranchForm = { name:string; code:string; slug:string; phoneNumber:string; whatsApp:string; address:string; references:string; catalogEnabled:boolean };
const EMPTY: BranchForm = { name:"",code:"",slug:"",phoneNumber:"",whatsApp:"",address:"",references:"",catalogEnabled:true };
const slugify=(value:string)=>value.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim().replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"").slice(0,120);

export const PosV2BranchesPage=()=>{
  const session=readPosSessionSnapshot();
  const isAdmin=resolvePosOperatorRole(session.token)==="admin";
  const api=useMemo(()=>new PosBranchApi(new FetchHttpClient(getPosApiBaseUrl())),[]);
  const http=useMemo(()=>new FetchHttpClient(getPosApiBaseUrl()),[]);
  const [addonOpen,setAddonOpen]=useState(false);
  const [branches,setBranches]=useState<PosBranch[]>([]);
  const [selectedId,setSelectedId]=useState(0);
  const [form,setForm]=useState<BranchForm>(EMPTY);
  const [creating,setCreating]=useState(false);
  const [editing,setEditing]=useState(false);
  const [activeId,setActiveId]=useState(()=>readActivePosBranchId(session.businessId));
  const [copyFrom,setCopyFrom]=useState<number|"">("");
  const [copyOptions,setCopyOptions]=useState(initialBranchCopyOptions);
  const [copyReadySource,setCopyReadySource]=useState<number|null>(null);
  const [copyNextStep,setCopyNextStep]=useState<BranchCopyNextStep|null>(null);
  const handleCopyReady=useCallback((sourceId:number|null,nextStep?:BranchCopyNextStep)=>{setCopyReadySource(sourceId);setCopyNextStep(nextStep??null);},[]);
  const preparingCopy=creating&&copyFrom!==""&&copyReadySource!==copyFrom&&!copyNextStep;
  const selectCopySource=(id:number|"")=>{setCopyFrom(id);setCopyOptions(initialBranchCopyOptions());setCopyReadySource(null);setCopyNextStep(null);};
  const [employees,setEmployees]=useState<EmployeeOption[]>([]);
  const [assigned,setAssigned]=useState<PosBranchEmployee[]>([]);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  const [error,setError]=useState("");
  const selected=branches.find(b=>b.id===selectedId)??null;

  const fromBranch=(b:PosBranch|null):BranchForm=>b?{name:b.name,code:b.code,slug:b.slug,phoneNumber:b.phoneNumber??"",whatsApp:b.whatsApp??"",address:b.address??"",references:b.references??"",catalogEnabled:b.catalogEnabled}:EMPTY;
  const load=async()=>{
    if(!session.token)return;
    try{
      const rows=await api.list(session.token); setBranches(rows);
      const stored=readActivePosBranchId(session.businessId);
      const preferred=rows.find(b=>b.id===stored)??rows.find(b=>b.isMain)??rows[0]??null;
      setSelectedId(current=>rows.some(b=>b.id===current)?current:preferred?.id??0);
      if(!creating)setForm(fromBranch(preferred));
    }catch(e){setError(e instanceof Error?e.message:"No se pudieron cargar las sucursales.")}
  };
  const loadEmployees=async(branchId:number)=>{
    if(!isAdmin||!session.token||!branchId)return;
    try{
      const [all,branchEmployees]=await Promise.all([
        http.request<EmployeeOption[]|{data?:EmployeeOption[]}>({method:"GET",path:`employee/business/${session.businessId}`,token:session.token,skipBranchHeader:true}),
        api.listEmployees(branchId,session.token),
      ]);
      setEmployees(Array.isArray(all)?all:all.data??[]); setAssigned(branchEmployees);
    }catch(e){setError(e instanceof Error?e.message:"No se pudo cargar el personal.")}
  };
  useEffect(()=>{void load()},[]);
  useEffect(()=>{if(creating)return;const b=branches.find(x=>x.id===selectedId)??null;setForm(fromBranch(b));if(b)void loadEmployees(b.id)},[selectedId,branches,creating]);
  const change=(key:keyof BranchForm,value:string|boolean)=>setForm(current=>{const next={...current,[key]:value} as BranchForm;if(key==="name"&&typeof value==="string"){if(!current.slug)next.slug=slugify(value);if(!current.code)next.code=slugify(value).replace(/-/g,"_").slice(0,30).toUpperCase()}return next});
  const save=async(e:FormEvent)=>{
    e.preventDefault();if(!isAdmin||!session.token)return;
    if(!form.name.trim()||!form.code.trim()||!form.slug.trim()){setError("Nombre, código y slug son obligatorios.");return}
    if(creating && copyFrom !== "" && copyReadySource !== copyFrom){setError("Selecciona los productos y confirma su inventario para continuar.");return;}
    setBusy(true);setError("");setMessage("");
    try{
      if(creating){if(copyFrom==="")await api.copyCapabilities(session.token);const created=await api.create({name:form.name.trim(),code:form.code.trim(),slug:slugify(form.slug),phoneNumber:form.phoneNumber.trim()||null,whatsApp:form.whatsApp.trim()||null,address:form.address.trim()||null,references:form.references.trim()||null,catalogEnabled:form.catalogEnabled,copyCatalogFromBranchId:copyFrom===""?null:Number(copyFrom),copyOptions:copyFrom!==""?copyOptions:{version:2,categories:false,products:false,prices:false,shipping:false,inventoryMode:'zero',inventory:[]}},session.token);setCreating(false);await load();setSelectedId(created.id);setMessage("Sucursal creada con las opciones de catálogo e inventario elegidas.")}
      else if(selected){const updated=await api.update(selected.id,{name:form.name.trim(),code:form.code.trim(),slug:slugify(form.slug),phoneNumber:form.phoneNumber.trim()||null,whatsApp:form.whatsApp.trim()||null,address:form.address.trim()||null,references:form.references.trim()||null,catalogEnabled:form.catalogEnabled},session.token);setBranches(cur=>cur.map(b=>b.id===updated.id?updated:b));if(readActivePosBranchId(session.businessId)===updated.id)persistPosBranch(updated);setMessage("Sucursal actualizada.")}
    }catch(err){if(err instanceof Error&&/no tiene sucursales|cupo vigente/.test(err.message))setAddonOpen(true);setError(err instanceof Error?err.message:"No fue posible guardar la sucursal.")}finally{setBusy(false)}
  };
  const toggleEmployee=async(emp:EmployeeOption)=>{if(!selected||!isAdmin||!session.token)return;const id=Number(emp.Id??0);if(!id)return;const active=assigned.some(a=>a.employeeId===id&&a.active);setBusy(true);try{active?await api.removeEmployee(selected.id,id,session.token):await api.assignEmployee(selected.id,id,{isPrimary:false},session.token);await loadEmployees(selected.id)}catch(err){setError(err instanceof Error?err.message:"No se pudo actualizar la asignación.")}finally{setBusy(false)}};
  const deactivate=async()=>{if(!selected||selected.isMain||!session.token)return;if(!window.confirm(`¿Desactivar ${selected.name}? Esto libera un lugar. El periodo ya pagado no se reembolsa. Puedes quitar el complemento al revisar tu siguiente pago en Más.`))return;setBusy(true);try{await api.update(selected.id,{active:false},session.token);await load();setMessage("Sucursal desactivada.")}catch(err){setError(err instanceof Error?err.message:"No se pudo desactivar la sucursal.")}finally{setBusy(false)}};

  return <PosV2Shell title="Sucursales">
<FeatureUnlockModal open={addonOpen} onClose={()=>setAddonOpen(false)} addonCapability="POS_EXTRA_BRANCHES" onPaymentSuccess={()=>{setError(null);setMessage("Complemento activado. Vuelve a guardar la sucursal.");}}/><div className={`pos-branches ${editing?"":"pos-branches--list"}`}>
    <aside className="pos-branches__sidebar"><div className="pos-branches__sidebar-title"><div><strong>Elige tu sucursal</strong><span>Elige la ubicación con la que quieres trabajar.</span></div>{isAdmin?<button type="button" onClick={()=>{setEditing(true);setCreating(true);setSelectedId(0);setForm(EMPTY);selectCopySource(branches.find(b=>b.isMain)?.id??"");setAssigned([]);setMessage("");setError("")}}>+ Nueva</button>:null}</div><div className="pos-branches__list">{branches.map(b=><article key={b.id} className={`pos-branches__item ${activeId===b.id?"is-active":""}`}><div><strong>{b.name}</strong><small>{b.address|| (b.isMain?"Sucursal principal":b.code)}</small></div><div className="pos-branches__row-actions">{activeId===b.id?<span className="pos-branches__badge">Activa</span>:<button type="button" onClick={()=>{persistPosBranch(b);setActiveId(b.id);setMessage(`Ahora trabajas en ${b.name}.`);setError("")}}>Usar</button>}{isAdmin?<button type="button" onClick={()=>{setEditing(true);setCreating(false);setSelectedId(b.id);setMessage("");setError("")}}>Editar<span className="sr-only"> {b.name}</span></button>:null}</div></article>)}</div>{!editing&&error?<p className="pos-branches__error" role="alert">{error}</p>:null}{!editing&&message?<p className="pos-branches__success" role="status">{message}</p>:null}</aside>
    {editing&&isAdmin?<div className="pos-branches__content"><button type="button" onClick={()=>{setEditing(false);setCreating(false)}}>← Volver a sucursales</button><form className="pos-branches__card" onSubmit={save}><div className="pos-branches__card-heading"><div><h2>{creating?"Nueva sucursal":selected?.name??"Sucursal"}</h2><p>{creating?"Crea una ubicación sin alterar la principal.":"Datos propios de esta sucursal."}</p></div>{selected?.isMain&&!creating?<span className="pos-branches__badge">Principal</span>:null}</div>
      <div className="pos-branches__grid"><label>Nombre<input autoCorrect="on" spellCheck={true} value={form.name} onChange={e=>change("name",e.target.value)} required/></label><label>Código<input value={form.code} onChange={e=>change("code",e.target.value)} required/></label><label>Slug público<input value={form.slug} onChange={e=>change("slug",slugify(e.target.value))} required/></label><label>Teléfono<input value={form.phoneNumber} onChange={e=>change("phoneNumber",e.target.value)}/></label><label>WhatsApp<input value={form.whatsApp} onChange={e=>change("whatsApp",e.target.value)}/></label><label className="pos-branches__span-2">Dirección<input autoCorrect="on" spellCheck={true} value={form.address} onChange={e=>change("address",e.target.value)}/></label><label className="pos-branches__span-2">Referencias<textarea autoCorrect="on" spellCheck={true} rows={2} value={form.references} onChange={e=>change("references",e.target.value)}/></label></div>
      <label className="pos-branches__toggle"><input type="checkbox" checked={form.catalogEnabled} onChange={e=>change("catalogEnabled",e.target.checked)}/><span>Catálogo público habilitado</span></label>
      {creating?<><label className="pos-branches__copy">Copiar desde<select value={copyFrom} disabled={busy} onChange={e=>selectCopySource(e.target.value?Number(e.target.value):"")}><option value="">Empezar vacía</option>{branches.map(b=><option value={b.id} key={b.id}>{b.name}</option>)}</select></label>
        {copyFrom!==""&&session.token?<BranchCopyOptions key={copyFrom} api={api} sourceId={copyFrom} sourceName={branches.find(branch=>branch.id===copyFrom)?.name??"la tienda seleccionada"} token={session.token} disabled={busy} value={copyOptions} onChange={setCopyOptions} onReady={handleCopyReady}/>:null}</>:null}
      {error?<div className="pos-branches__error">{error}</div>:null}{message?<div className="pos-branches__success">{message}</div>:null}<div className="pos-branches__actions"><button className="is-primary" type={creating&&copyNextStep?"button":"submit"} disabled={busy||preparingCopy} onClick={creating&&copyNextStep?copyNextStep.onClick:undefined}>{busy?<LoadingSkeleton variant="inline" label="Guardando…" />:preparingCopy?<LoadingSkeleton variant="inline" label="Cargando productos…" />:creating?copyNextStep?.label??"Crear sucursal":"Guardar cambios"}</button>{!creating&&selected&&!selected.isMain?<button type="button" className="is-danger" disabled={busy} onClick={()=>void deactivate()}>Desactivar</button>:null}</div>
    </form>
    {!creating&&selected?<section className="pos-branches__card"><div className="pos-branches__card-heading"><div><h2>Personal asignado</h2><p>Elige quién puede operar esta sucursal.</p></div></div><div className="pos-branches__employees">{employees.map(emp=>{const id=Number(emp.Id??0);const checked=assigned.some(a=>a.employeeId===id&&a.active);return <label className="pos-branches__employee" key={id}><span><strong>{`${emp.Name??""} ${emp.LastName??""}`.trim()||emp.Email||`Empleado ${id}`}</strong><small>{emp.Email} · {emp.Role}</small></span><input type="checkbox" checked={checked} disabled={busy||id===session.employeeId} onChange={()=>void toggleEmployee(emp)}/></label>})}</div></section>:null}
    </div>:null}</div></PosV2Shell>;
};
