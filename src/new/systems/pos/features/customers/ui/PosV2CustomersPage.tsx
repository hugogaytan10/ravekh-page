import {SkeletonRows, SkeletonText} from '../../../../../core/ui/LayoutSkeleton';
import {LoadingSkeleton} from "../../../../../core/ui/LoadingSkeleton";
import { posMoneyFormatter } from "../../../shared/config/posCurrency";
import { FormEvent, useEffect, useMemo, useState } from "react";
import { ModernSystemsFactory } from "../../../../../index";
import { getPosApiBaseUrl } from "../../../shared/config/posEnv";
import { CustomerSalesPeriod, CustomerSex } from "../model/Customer";
import { PosV2Shell } from "../../../shared/ui/PosV2Shell";
import { POS_SESSION_STORAGE_KEYS } from "../../../shared/config/posSession";
import "./PosV2CustomersPage.css";

const TOKEN_KEY = POS_SESSION_STORAGE_KEYS.token;
const BUSINESS_ID_KEY = POS_SESSION_STORAGE_KEYS.businessId;
const API_BASE_URL = getPosApiBaseUrl();

type CustomerVm = {
  id: number;
  name: string;
  contact: string;
  reference: string;
  canPayLater: boolean;
};

type CustomerSaleVm = {
  orderId: number;
  date: string;
  total: number;
  status: string;
};

const SEX_LABELS: Record<CustomerSex, string> = {
  M: "Masculino",
  F: "Femenino",
  O: "Otro",
};

const PERIOD_LABELS: Record<CustomerSalesPeriod, string> = {
  DAY: "Día",
  MONTH: "Mes",
  YEAR: "Año",
};

export const PosV2CustomersPage = () => {
  const [token] = useState(() => window.localStorage.getItem(TOKEN_KEY) ?? "");
  const [businessId] = useState(() =>
    Number(window.localStorage.getItem(BUSINESS_ID_KEY) ?? ""),
  );
  const [search, setSearch] = useState("");
  const [customers, setCustomers] = useState<CustomerVm[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [openForm, setOpenForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [deleteCandidate, setDeleteCandidate] = useState<CustomerVm | null>(null);

  const [salesCustomer, setSalesCustomer] = useState<CustomerVm | null>(null);
  const [salesPeriod, setSalesPeriod] = useState<CustomerSalesPeriod>("DAY");
  const [salesLoading, setSalesLoading] = useState(false);
  const [salesRows, setSalesRows] = useState<CustomerSaleVm[]>([]);

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [address, setAddress] = useState("");
  const [reference, setReference] = useState("");
  const [notes, setNotes] = useState("");
  const [sex, setSex] = useState<CustomerSex>("M");
  const [canPayLater, setCanPayLater] = useState(false);

  const page = useMemo(() => {
    const factory = new ModernSystemsFactory(API_BASE_URL);
    return factory.createPosCustomerPage();
  }, []);

  const resetForm = () => {
    setEditingId(null);
    setName("");
    setPhone("");
    setEmail("");
    setAddress("");
    setReference("");
    setNotes("");
    setSex("M");
    setCanPayLater(false);
  };

  const loadCustomers = async () => {
    if (!token || !Number.isFinite(businessId) || businessId <= 0) {
      setError("No hay sesión activa para cargar clientes.");
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const rows = await page.getCustomerCards(businessId, token, search);
      setCustomers(rows);
      if (rows.length === 0 && !search.trim()) {
        setToast("Aún no tienes clientes.");
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No fue posible cargar clientes.");
      setCustomers([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!toast) return;
    const timeout = window.setTimeout(() => setToast(null), 2300);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  const loadSales = async (customer: CustomerVm, period: CustomerSalesPeriod) => {
    if (!token) return;

    setSalesLoading(true);
    try {
      const rows = await page.getCustomerSales(customer.id, period, token);
      setSalesRows(rows);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "No fue posible cargar ventas del cliente.",
      );
      setSalesRows([]);
    } finally {
      setSalesLoading(false);
    }
  };

  useEffect(() => {
    void loadCustomers();
  }, [search]);

  useEffect(() => {
    if (salesCustomer) {
      void loadSales(salesCustomer, salesPeriod);
    }
  }, [salesCustomer, salesPeriod]);

  const startCreate = () => {
    resetForm();
    setOpenForm(true);
  };

  const startEdit = async (customerId: number) => {
    if (!token) return;

    try {
      const selected = await page.getCustomerDetail(customerId, businessId, token);
      setEditingId(selected.id);
      setName(selected.name);
      setPhone(selected.phoneNumber);
      setEmail(selected.email);
      setAddress(selected.address);
      setReference(selected.reference);
      setNotes(selected.notes);
      setSex(selected.sex);
      setCanPayLater(selected.canPayLater);
      setOpenForm(true);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "No se pudo preparar la edición del cliente.",
      );
    }
  };

  const saveCustomer = async (event: FormEvent) => {
    event.preventDefault();
    if (!token || !Number.isFinite(businessId) || businessId <= 0) return;

    if (!name.trim()) {
      setError("El nombre es obligatorio.");
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await page.upsertCustomer(
        token,
        {
          businessId,
          business_customers: {
            businessId,
            reference: reference.trim() || undefined,
            notes: notes.trim() || undefined,
            canPayLater,
          },
          customer: {
            id: editingId ?? undefined,
            name: name.trim(),
            phoneNumber: phone.trim() || undefined,
            email: email.trim() || undefined,
            address: address.trim() || undefined,
            sex,
          },
        },
        editingId ?? undefined,
      );

      setOpenForm(false);
      resetForm();
      setToast(editingId ? "Cliente actualizado." : "Cliente creado.");
      await loadCustomers();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No fue posible guardar el cliente.");
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!token || !deleteCandidate) return;

    try {
      await page.deleteCustomer(
        deleteCandidate.id,
        { businessId, customerId: deleteCandidate.id },
        token,
      );
      setDeleteCandidate(null);
      setToast("Cliente eliminado.");
      await loadCustomers();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo eliminar el cliente.");
    }
  };

  const salesTotal = salesRows.reduce((sum, row) => sum + row.total, 0);

  return (
    <PosV2Shell
      title="Clientes"

    >
      <section className="pos-v2-customers">
        <header>
          <div><h2>Tu cartera de clientes</h2><p>Consulta sus datos y el historial de sus compras.</p></div>
          <button type="button" className="is-primary" onClick={startCreate}>
            + Nuevo cliente
          </button>
        </header>

        <input autoCorrect="on" spellCheck={true}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Buscar por nombre, contacto o referencia"
          aria-label="Buscar clientes"
        />

        {error ? <p className="pos-v2-customers__error">{error}</p> : null}
        {toast ? (
          <p className="pos-v2-customers__toast" role="status">
            {toast}
          </p>
        ) : null}
        {loading ? <SkeletonRows count={1} label="Cargando clientes...">
            <ul>
              <li>
                <div>
                  <strong>
                    <SkeletonText />
                  </strong>
                  <span>
                    <SkeletonText />
                  </span>
                  <small>
                    <SkeletonText />
                  </small>
                  <small>
                    <SkeletonText />
                  </small>
                </div>
                <div className="pos-v2-customers__actions">
                  <button type="button" disabled tabIndex={-1}>
                    <SkeletonText />
                  </button>
                  <button type="button" disabled tabIndex={-1}>
                    <SkeletonText />
                  </button>
                  <button className="is-danger" type="button" disabled tabIndex={-1}>
                    <SkeletonText />
                  </button>
                </div>
              </li>
              <li>
                <div>
                  <strong>
                    <SkeletonText />
                  </strong>
                  <span>
                    <SkeletonText />
                  </span>
                  <small>
                    <SkeletonText />
                  </small>
                  <small>
                    <SkeletonText />
                  </small>
                </div>
                <div className="pos-v2-customers__actions">
                  <button type="button" disabled tabIndex={-1}>
                    <SkeletonText />
                  </button>
                  <button type="button" disabled tabIndex={-1}>
                    <SkeletonText />
                  </button>
                  <button className="is-danger" type="button" disabled tabIndex={-1}>
                    <SkeletonText />
                  </button>
                </div>
              </li>
              <li>
                <div>
                  <strong>
                    <SkeletonText />
                  </strong>
                  <span>
                    <SkeletonText />
                  </span>
                  <small>
                    <SkeletonText />
                  </small>
                  <small>
                    <SkeletonText />
                  </small>
                </div>
                <div className="pos-v2-customers__actions">
                  <button type="button" disabled tabIndex={-1}>
                    <SkeletonText />
                  </button>
                  <button type="button" disabled tabIndex={-1}>
                    <SkeletonText />
                  </button>
                  <button className="is-danger" type="button" disabled tabIndex={-1}>
                    <SkeletonText />
                  </button>
                </div>
              </li>
            </ul>
          </SkeletonRows> : null}

        {!loading ? (
          <ul>
            {customers.map((customer) => (
              <li key={customer.id}>
                <div>
                  <strong>{customer.name}</strong>
                  <span>{customer.contact}</span>
                  {customer.reference ? <small>Referencia: {customer.reference}</small> : null}
                  <small>
                    {customer.canPayLater
                      ? "Pago aplazado habilitado"
                      : "Pago aplazado deshabilitado"}
                  </small>
                </div>
                <div className="pos-v2-customers__actions">
                  <button type="button" onClick={() => void startEdit(customer.id)}>
                    Editar
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSalesCustomer(customer);
                      setSalesPeriod("DAY");
                    }}
                  >
                    Ventas
                  </button>
                  <button
                    type="button"
                    className="is-danger"
                    onClick={() => setDeleteCandidate(customer)}
                  >
                    Eliminar
                  </button>
                </div>
              </li>
            ))}
            {customers.length === 0 ? (
              <li className="is-empty">Aún no tienes clientes.</li>
            ) : null}
          </ul>
        ) : null}

        {openForm ? (
          <section className="pos-v2-customers__modal" role="dialog" aria-modal="true">
            <form onSubmit={saveCustomer}>
              <h3>{editingId ? "Editar cliente" : "Nuevo cliente"}</h3>
              <div className="pos-v2-customers__grid">
                <input autoCorrect="on" spellCheck={true}
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Nombre"
                  required
                />
                <input
                  value={phone}
                  onChange={(event) => setPhone(event.target.value)}
                  placeholder="Teléfono"
                />
                <input
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="Correo"
                  type="email"
                />
                <input autoCorrect="on" spellCheck={true}
                  value={address}
                  onChange={(event) => setAddress(event.target.value)}
                  placeholder="Dirección"
                />
                <input autoCorrect="on" spellCheck={true}
                  value={reference}
                  onChange={(event) => setReference(event.target.value)}
                  placeholder="Referencia"
                  maxLength={100}
                />
                <select
                  value={sex}
                  onChange={(event) => setSex(event.target.value as CustomerSex)}
                  aria-label="Sexo del cliente"
                >
                  <option value="M">{SEX_LABELS.M}</option>
                  <option value="F">{SEX_LABELS.F}</option>
                  <option value="O">{SEX_LABELS.O}</option>
                </select>
              </div>
              <textarea autoCorrect="on" spellCheck={true}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                placeholder="Notas"
                rows={3}
                maxLength={100}
              />
              <label className="pos-v2-customers__switch">
                <input
                  type="checkbox"
                  checked={canPayLater}
                  onChange={(event) => setCanPayLater(event.target.checked)}
                />
                <span className="slider" aria-hidden="true" />
                <span>Permitir pago aplazado</span>
              </label>
              <div className="pos-v2-customers__actions">
                <button
                  type="button"
                  onClick={() => {
                    setOpenForm(false);
                    resetForm();
                  }}
                >
                  Cancelar
                </button>
                <button type="submit" className="is-primary" disabled={saving}>
                  {saving ? <LoadingSkeleton variant="inline" label="Guardando..." /> : "Guardar"}
                </button>
              </div>
            </form>
          </section>
        ) : null}

        {deleteCandidate ? (
          <section className="pos-v2-customers__modal" role="dialog" aria-modal="true">
            <article className="pos-v2-customers__confirm">
              <h3>Eliminar cliente</h3>
              <p>
                ¿Seguro que deseas eliminar a <strong>{deleteCandidate.name}</strong>? Esta acción
                no se puede deshacer.
              </p>
              <div className="pos-v2-customers__actions">
                <button type="button" onClick={() => setDeleteCandidate(null)}>
                  Cancelar
                </button>
                <button type="button" className="is-danger" onClick={() => void confirmDelete()}>
                  Eliminar
                </button>
              </div>
            </article>
          </section>
        ) : null}

        {salesCustomer ? (
          <section className="pos-v2-customers__modal" role="dialog" aria-modal="true">
            <article className="pos-v2-customers__confirm">
              <header className="pos-v2-customers__sales-head">
                <h3>Ventas de {salesCustomer.name}</h3>
                <button type="button" onClick={() => setSalesCustomer(null)}>
                  Cerrar
                </button>
              </header>
              <div className="pos-v2-customers__sales-filter">
                <label>Periodo</label>
                <select
                  value={salesPeriod}
                  onChange={(event) =>
                    setSalesPeriod(event.target.value as CustomerSalesPeriod)
                  }
                >
                  <option value="DAY">{PERIOD_LABELS.DAY}</option>
                  <option value="MONTH">{PERIOD_LABELS.MONTH}</option>
                  <option value="YEAR">{PERIOD_LABELS.YEAR}</option>
                </select>
              </div>
              <p>
                Total: {posMoneyFormatter.format(salesTotal)} • {salesRows.length} venta(s)
              </p>
              {salesLoading ? (
                <SkeletonRows label="Cargando ventas">
                    <ul className="pos-v2-customers__sales-list">
                      <li>
                        <strong>
                          <SkeletonText />
                        </strong>
                        <span>
                          <SkeletonText />
                        </span>
                        <small>
                          <SkeletonText />
                        </small>
                        <small>
                          <SkeletonText />
                        </small>
                      </li>
                      <li>
                        <strong>
                          <SkeletonText />
                        </strong>
                        <span>
                          <SkeletonText />
                        </span>
                        <small>
                          <SkeletonText />
                        </small>
                        <small>
                          <SkeletonText />
                        </small>
                      </li>
                      <li>
                        <strong>
                          <SkeletonText />
                        </strong>
                        <span>
                          <SkeletonText />
                        </span>
                        <small>
                          <SkeletonText />
                        </small>
                        <small>
                          <SkeletonText />
                        </small>
                      </li>
                      <li className="is-empty">
                        <SkeletonText />
                      </li>
                    </ul>
                  </SkeletonRows>
              ) : (
                <ul className="pos-v2-customers__sales-list">
                  {salesRows.map((row) => (
                    <li key={`${row.orderId}-${row.date}`}>
                      <strong>Pedido #{row.orderId || "N/A"}</strong>
                      <span>{row.date || "Sin fecha"}</span>
                      <small>{row.status}</small>
                      <small>{posMoneyFormatter.format(row.total)}</small>
                    </li>
                  ))}
                  {salesRows.length === 0 ? (
                    <li className="is-empty">Sin ventas para este periodo.</li>
                  ) : null}
                </ul>
              )}
            </article>
          </section>
        ) : null}
      </section>
    </PosV2Shell>
  );
};
