import {SkeletonRows, SkeletonText} from '../../../../../core/ui/LayoutSkeleton';
import {LoadingSkeleton} from "../../../../../core/ui/LoadingSkeleton";
import {useEffect, useMemo, useRef, useState} from "react";
import {Link, Navigate} from "react-router-dom";
import {FetchHttpClient} from "../../../../../core/api/FetchHttpClient";
import {POS_V2_PATHS} from "../../../routing/PosV2Paths";
import {getPosApiBaseUrl} from "../../../shared/config/posEnv";
import {readPosSessionSnapshot, getPosAttendanceRole} from "../../../shared/config/posSession";
import {PosV2Shell} from "../../../shared/ui/PosV2Shell";
import "./PosV2AttendancePage.css";

type Action = "CLOCK_IN" | "BREAK_START" | "BREAK_END" | "CLOCK_OUT";
type Punch = {id:string; action:Action; occurredAt:string};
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
  </li>)}</ul>;
}

export function PosV2AttendancePage() {
  const {token} = readPosSessionSnapshot();
  const role = getPosAttendanceRole(token);
  if (!role) return <Navigate to={POS_V2_PATHS.more} replace />;
  return <PosV2Shell title="Mi asistencia">
    <div className="pos-attendance">
      <Link to={POS_V2_PATHS.more}>Volver a Más</Link>
      <PersonalAttendance token={token} />
      {role === "ADMINISTRADOR" && <TeamAttendance token={token} />}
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
      record: (action:Action, revision:string|null, openingCash?:number) => client.request<Attendance>({
        path:endpoint, method:"POST", token, body:{action,revision,...(action === "CLOCK_IN" && openingCash !== undefined ? {openingCash} : {})},
      }),
    };
  },[token]);
}

function PersonalAttendance({token}: {token:string}) {
  const api = useAttendanceApi(token);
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

  const record = async (action:Action) => {
    if (!data || busy || inFlight.current) return;
    const amount = Number(openingCash.replace(",","."));
    if(canAssignCashFund && action === "CLOCK_IN" && (!openingCash.trim() || !Number.isFinite(amount) || amount < 0 || amount > 9999999999.99 || Math.abs(amount*100-Math.round(amount*100))>0.0001)) {setError("Indica un fondo inicial válido, con hasta dos decimales. Puede ser cero.");return;}
    inFlight.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      setData(await api.record(action,data.revision,canAssignCashFund ? amount : undefined));
      setNotice("Movimiento registrado.");
      setBusy(false);
    } catch (cause) {
      setError(showError(cause,"No se pudo confirmar. Revisa tus movimientos antes de intentarlo otra vez."));
      setData(null);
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
      {data.cashShift && <p>Fondo: {Number(data.cashShift.openingCash).toFixed(2)} {data.cashShift.currency}. {data.cashShift.closingId ? "Incluido en un corte." : data.cashShift.endedAt ? "Pendiente de corte por administrador o gerente." : "Fondo autorizado. Los descansos conservan el fondo."}</p>}
      {!canAssignCashFund && !data.cashShift && <p>El administrador o gerente asigna tu fondo de caja después de que registres tu entrada.</p>}
      <div className="pos-attendance__actions">{data.nextActions.map(action =>
        <button type="button" key={action} disabled={busy} onClick={() => void record(action)}>{buttons[action]}</button>)}</div>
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
