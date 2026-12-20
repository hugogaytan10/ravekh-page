import {SkeletonRows, SkeletonText} from '../../../../../core/ui/LayoutSkeleton';
import {LoadingSkeleton} from "../../../../../core/ui/LoadingSkeleton";
import {useEffect, useMemo, useRef, useState} from "react";
import {Link, Navigate} from "react-router-dom";
import {FetchHttpClient} from "../../../../../core/api/FetchHttpClient";
import {POS_V2_PATHS} from "../../../routing/PosV2Paths";
import {readActivePosBranchId, POS_BRANCH_UPDATED_EVENT} from "../../../shared/config/posBranch";
import {getPosApiBaseUrl} from "../../../shared/config/posEnv";
import {readPosSessionSnapshot, getPosAttendanceRole} from "../../../shared/config/posSession";
import {PosV2Shell} from "../../../shared/ui/PosV2Shell";
import "./PosV2AttendancePage.css";

type Action = "CLOCK_IN" | "BREAK_START" | "BREAK_END" | "CLOCK_OUT";
type BreakCash = {countedCash:number|null; currency:string; decision:'CLOSE'|'SKIP'|'LEGACY'; closingId:string|null; totals:{MoneyTipe:string; total:number}[]};
type BreakPreview = {branchId:number; currency:string; totals:{MoneyTipe:string; total:number}[]; revision:string|null; requestedBranchId:number};
type BreakChoice = {decision:'CLOSE'|'SKIP'; countedCash:number; acceptResponsibility:boolean};
type Punch = {id:string; action:Action; occurredAt:string; breakCash?:BreakCash|null};
type Attendance = {cashShift?: {openingCash:number; currency:string; endedAt:string|null; closingId:string|null}|null; events:Punch[]; revision:string|null; nextActions:Action[]};
type Staff = {id:number; name:string; role:string; active:number};
type HistoryPage = {events:Punch[]; nextCursor:string|null};

const endpoint = "employee-attendance";
const buttons:Record<Action,string> = {
  CLOCK_IN:"Registrar entrada", BREAK_START:"Iniciar descanso",
  BREAK_END:"Terminar descanso", CLOCK_OUT:"Registrar salida",
};
const movements:Record<Action,string> = {
  CLOCK_IN:"Entrada", BREAK_START:"Inicio de descanso",
  BREAK_END:"Fin de descanso", CLOCK_OUT:"Salida",
};
const status:Record<Action,string> = {
  CLOCK_IN:"En turno", BREAK_START:"En descanso", BREAK_END:"En turno", CLOCK_OUT:"Fuera de turno",
};
const showError = (cause:unknown, fallback:string) => cause instanceof Error ? cause.message : fallback;

function History({events}: {events:Punch[]}) {
  if (!events.length) return <p>No hay movimientos registrados.</p>;
  return <ul className="pos-attendance__history">{events.map(event => <li key={event.id}>
    <strong>{movements[event.action]}</strong>
    <time dateTime={event.occurredAt}>{new Date(event.occurredAt).toLocaleString("es-MX")}</time>
    {event.breakCash && <div className="pos-attendance__cash-history">
      <span>{event.breakCash.countedCash === null ? "Efectivo sin contar (versión anterior)" : `Efectivo contado: ${Number(event.breakCash.countedCash).toFixed(2)} ${event.breakCash.currency}`}</span>
      <span>{event.breakCash.decision === "CLOSE" ? `Corte #${event.breakCash.closingId} registrado` : event.breakCash.decision === "SKIP" ? "Sin corte, bajo su responsabilidad" : "Sin corte, registrado desde una versión anterior"}</span>
      <span>Total pendiente al descansar: {event.breakCash.totals.map(item=>`${Number(item.total).toFixed(2)} ${item.MoneyTipe}`).join(" · ") || `0.00 ${event.breakCash.currency}`}</span>
    </div>}
  </li>)}</ul>;
}

export function PosV2AttendancePage() {
  const {token} = readPosSessionSnapshot();
  const role = getPosAttendanceRole(token);
  if (!role) return <Navigate to={POS_V2_PATHS.more} replace />;
  return <PosV2Shell title="Mi asistencia">
    <div className="pos-attendance">
      <Link to={POS_V2_PATHS.more}>Volver a Más</Link>
      <PersonalAttendance key={token} token={token} />
      {role === "ADMINISTRADOR" && <TeamAttendance key={token} token={token} />}
    </div>
  </PosV2Shell>;
}

function useAttendanceApi(token:string) {
  return useMemo(() => {
    const client = new FetchHttpClient(getPosApiBaseUrl());
    return {
      get: <T,>(path:string, before?:string) => client.request<T>({
        path, method:"GET", token, skipBranchHeader:true, query:{before},
      }),
      preview: (branchId:number) => client.request<Omit<BreakPreview,"requestedBranchId">>({path:endpoint+"/break-preview",method:"POST",token,branchId,body:{}}),
      record: (action:Action, revision:string|null, openingCash?:number, breakCash?:BreakChoice, branchId?:number) => client.request<Attendance>({
        path:endpoint, method:"POST", token, branchId, body:{action,revision,...(action === "CLOCK_IN" && openingCash !== undefined ? {openingCash} : {}),...(breakCash ? {breakCash} : {})},
      }),
    };
  },[token]);
}

function PersonalAttendance({token}: {token:string}) {
  const api = useAttendanceApi(token);
  const role = getPosAttendanceRole(token);
  const canAssignCashFund = role === "ADMINISTRADOR" || role === "GERENTE";
  const [breakPreview,setBreakPreview] = useState<BreakPreview|null>(null);
  const [countedCash,setCountedCash] = useState("");
  const [acceptSkip,setAcceptSkip] = useState(false);
  const [data,setData] = useState<Attendance|null>(null);
  const [busy,setBusy] = useState(true);
  const [error,setError] = useState("");
  const [notice,setNotice] = useState("");
  const [openingCash,setOpeningCash] = useState("0");
  const [refresh,setRefresh] = useState(0);
  const inFlight = useRef(false);

  useEffect(() => {
    let active = true;
    setBusy(true);
    api.get<Attendance>(endpoint).then(result => {
      if (active) setData(result);
    }).catch(cause => {
      if (active) setError(showError(cause,"No se pudo consultar tu asistencia."));
    }).finally(() => {
      if (active) setBusy(false);
    });
    return () => { active = false; };
  },[api,refresh]);

  useEffect(()=> {
    const reset = ()=>{setBreakPreview(null);setRefresh(value=>value+1);};
    window.addEventListener(POS_BRANCH_UPDATED_EVENT,reset);
    return ()=>window.removeEventListener(POS_BRANCH_UPDATED_EVENT,reset);
  },[]);

  const startBreak = async()=> {
    if (!data || busy || inFlight.current) return;
    inFlight.current=true;setBusy(true);setError("");setNotice("");
    const branchId = readActivePosBranchId();
    try {
      const preview = await api.preview(branchId);
      if (readActivePosBranchId() !== branchId) {setError("La sucursal cambió. Vuelve a consultar tu caja.");return;}
      if (preview.revision !== data.revision) {setRefresh(value=>value+1);setError("Tu asistencia cambió. Revisa el estado actual.");return;}
      setCountedCash("");setAcceptSkip(false);setBreakPreview({...preview,requestedBranchId:branchId});
    } catch(cause) {setError(showError(cause,"No se pudo consultar tu caja."));}
    finally {inFlight.current=false;setBusy(false);}
  };

  const record = async (action:Action, decision?:'CLOSE'|'SKIP') => {
    if (!data || busy || inFlight.current) return;
    const count = Number(countedCash.replace(",","."));
    if (action === "BREAK_START") {
      if (!decision || !breakPreview || breakPreview.revision !== data.revision || readActivePosBranchId() !== breakPreview.requestedBranchId) {setBreakPreview(null);setError("Vuelve a consultar tu caja.");return;}
      if (!countedCash.trim() || !Number.isFinite(count) || count<0 || count>9999999999.99 || Math.abs(count*100-Math.round(count*100))>0.0001) {setError("Indica el efectivo contado, con hasta dos decimales. Puede ser cero.");return;}
      if (decision === "SKIP" && !acceptSkip) {setError("Confirma que continuarás sin corte bajo tu responsabilidad.");return;}
    }
    const amount = Number(openingCash.replace(",","."));
    if(canAssignCashFund && action === "CLOCK_IN" && (!openingCash.trim() || !Number.isFinite(amount) || amount < 0 || amount > 9999999999.99 || Math.abs(amount*100-Math.round(amount*100))>0.0001)) {setError("Indica un fondo inicial válido, con hasta dos decimales. Puede ser cero.");return;}
    inFlight.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      setData(await api.record(action,data.revision,canAssignCashFund ? amount : undefined,decision ? {decision,countedCash:count,acceptResponsibility:acceptSkip} : undefined,decision ? breakPreview!.branchId : undefined));
      setBreakPreview(null);
      setNotice(decision === "CLOSE" ? "Corte y descanso registrados." : decision === "SKIP" ? "Descanso registrado sin corte, bajo tu responsabilidad." : "Movimiento registrado.");
      setBusy(false);
    } catch (cause) {
      setError(showError(cause,"No se pudo confirmar. Revisa tus movimientos antes de intentarlo otra vez."));
      setData(null);
      setBreakPreview(null);
      setRefresh(value => value + 1);
    } finally { inFlight.current = false; }
  };

  return <section className="pos-attendance__panel" aria-labelledby="attendance-own">
    <h2 id="attendance-own">Mi turno</h2>
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert">{error}</p>}
    {busy && <p role="status"><LoadingSkeleton variant="inline" label="Consultando asistencia…" /></p>}
    {data ? <>
      <p><strong>{status[data.events[0]?.action ?? "CLOCK_OUT"]}</strong></p>
      {canAssignCashFund && data.nextActions.includes("CLOCK_IN") && <label>Fondo inicial de caja
        <input aria-label="Fondo inicial de caja" inputMode="decimal" value={openingCash} onChange={event=>setOpeningCash(event.target.value)} disabled={busy}/>
        <small>Efectivo para abrir caja en la sucursal seleccionada. No cuenta como venta.</small>
      </label>}
      {data.cashShift && <p>Fondo: {Number(data.cashShift.openingCash).toFixed(2)} {data.cashShift.currency}. {data.cashShift.closingId ? "Incluido en un corte." : data.cashShift.endedAt ? "Pendiente de corte por administrador o gerente." : "Fondo autorizado. En cada descanso puedes registrar un corte."}</p>}
      {!canAssignCashFund && !data.cashShift && <p>El administrador o gerente asigna tu fondo de caja después de que registres tu entrada.</p>}
      {!breakPreview && <div className="pos-attendance__actions">{data.nextActions.map(action =>
        <button type="button" key={action} disabled={busy} onClick={() => void (action === "BREAK_START" ? startBreak() : record(action))}>{buttons[action]}</button>)}</div>}
      {breakPreview && <section className="pos-attendance__break-cash" aria-labelledby="break-cash-heading">
        <h3 id="break-cash-heading">Caja antes del descanso</h3>
        <p>Total pendiente de corte (incluye todos los métodos de pago): <strong>{breakPreview.totals.map(item=>`${Number(item.total).toFixed(2)} ${item.MoneyTipe}`).join(" · ") || `0.00 ${breakPreview.currency}`}</strong></p>
        <label>Efectivo contado ({breakPreview.currency})
          <input aria-label="Efectivo contado antes del descanso" inputMode="decimal" placeholder="0.00" value={countedCash} onChange={event=>setCountedCash(event.target.value)} disabled={busy}/>
          <small>Cuenta el efectivo físico que dejas en caja. Se guardará junto con este descanso.</small>
        </label>
        <button type="button" disabled={busy} onClick={()=>void record("BREAK_START","CLOSE")}>Hacer corte e iniciar descanso</button>
        <p>Si omites el corte, los importes seguirán pendientes y se incluirán en el próximo corte. Contar el efectivo no registra un retiro ni un nuevo fondo.</p>
        <label className="pos-attendance__responsibility"><input type="checkbox" checked={acceptSkip} onChange={event=>setAcceptSkip(event.target.checked)} disabled={busy}/>Acepto continuar sin corte bajo mi responsabilidad.</label>
        <div className="pos-attendance__actions">
          <button type="button" disabled={busy||!acceptSkip} onClick={()=>void record("BREAK_START","SKIP")}>Iniciar descanso sin corte</button>
          <button type="button" disabled={busy} onClick={()=>setBreakPreview(null)}>Cancelar</button>
        </div>
      </section>}
      <h3>Últimos movimientos</h3>
      <History events={data.events} />
    </> : !busy && <button type="button" onClick={() => { setError(""); setRefresh(value => value + 1); }}>Volver a consultar</button>}
  </section>;
}

function TeamAttendance({token}: {token:string}) {
  const api = useAttendanceApi(token);
  const [staff,setStaff] = useState<Staff[]|null>(null);
  const [employeeId,setEmployeeId] = useState("");
  const [error,setError] = useState("");
  const [refresh,setRefresh] = useState(0);

  useEffect(() => {
    let active = true;
    api.get<Staff[]>(endpoint + "/team").then(result => {
      if (active) setStaff(result);
    }).catch(cause => {
      if (active) setError(showError(cause,"No se pudo consultar el equipo."));
    });
    return () => { active = false; };
  },[api,refresh]);

  return <section className="pos-attendance__panel" aria-labelledby="attendance-team">
    <h2 id="attendance-team">Asistencia del equipo</h2>
    {!staff && !error && <SkeletonRows label="Consultando empleados"><label><SkeletonText /><select disabled /></label></SkeletonRows>}
    {error && <><p role="alert">{error}</p><button type="button" onClick={() => { setError(""); setRefresh(value => value + 1); }}>Reintentar</button></>}
    {staff?.length === 0 && <p>No hay empleados para mostrar.</p>}
    {!!staff?.length && <label>Empleado
      <select value={employeeId} onChange={event => setEmployeeId(event.target.value)}>
        <option value="">Selecciona un empleado</option>
        {staff.map(employee => <option key={employee.id} value={employee.id}>
          {employee.name} · {employee.role}{Number(employee.active) ? "" : " · Inactivo"}
        </option>)}
      </select>
    </label>}
    {employeeId && <TeamHistory key={employeeId} api={api} employeeId={employeeId} />}
  </section>;
}

function TeamHistory({api,employeeId}: {api:ReturnType<typeof useAttendanceApi>; employeeId:string}) {
  const [events,setEvents] = useState<Punch[]|null>(null);
  const [before,setBefore] = useState<string>();
  const [nextCursor,setNextCursor] = useState<string|null>(null);
  const [loading,setLoading] = useState(true);
  const [error,setError] = useState("");
  const [refresh,setRefresh] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    api.get<HistoryPage>(endpoint + "/team/" + encodeURIComponent(employeeId),before).then(page => {
      if (!active) return;
      setEvents(current => before ? [...(current ?? []),...page.events] : page.events);
      setNextCursor(page.nextCursor);
    }).catch(cause => {
      if (active) setError(showError(cause,"No se pudo consultar el historial."));
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  },[api,employeeId,before,refresh]);

  return <>
    {events && <History events={events} />}
    {loading && <SkeletonRows label="Consultando movimientos…">
        <ul className="pos-attendance__history">
          <SkeletonRows count={3}>
            <li>
              <strong>
                <SkeletonText />
              </strong>
              <time>
                <SkeletonText />
              </time>
            </li>
          </SkeletonRows>
        </ul>
      </SkeletonRows>}
    {error && <><p role="alert">{error}</p><button type="button" onClick={() => { setError(""); setRefresh(value => value + 1); }}>Reintentar</button></>}
    {!error && !loading && nextCursor && <button type="button" onClick={() => setBefore(nextCursor)}>Ver movimientos anteriores</button>}
  </>;
}
