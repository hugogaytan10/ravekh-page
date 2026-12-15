import {SkeletonRows, SkeletonText} from '../../../../../core/ui/LayoutSkeleton';
import {LoadingSkeleton} from "../../../../../core/ui/LoadingSkeleton";
import {mexicoReportDate, useDayOnlyReports} from "../../../shared/hooks/useDayOnlyReports";
import {OrderCancellationDialog,OrderCancellationHistory} from "./OrderCancellationDialog";
import { loadReportTicket, renderReportTicket } from "./reportTicket";
import { readTicketCustomization } from "../../../shared/config/posTicket";
import { readPosPrinters, getDefaultPosPrinter } from "../../../shared/config/posPrinters";
import { Link } from "react-router-dom";
import { posMoneyFormatter as moneyFormatter } from "../../../shared/config/posCurrency";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArcElement,
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  Filler,
  Legend,
  LineElement,
  LinearScale,
  PointElement,
  Tooltip,
} from "chart.js";
import { Bar, Doughnut, Line } from "react-chartjs-2";
import { HiMiniCube, HiMiniUser, HiMiniUserGroup } from "react-icons/hi2";
import { ModernSystemsFactory } from "../../../../../index";
import { getPosApiBaseUrl } from "../../../shared/config/posEnv";
import { PosV2Shell } from "../../../shared/ui/PosV2Shell";
import type { IncomePoint, ReportRange, ReportSale, SalesTicket } from "../model/SalesReport";
import type { ReportSummaryViewModel } from "../pages/ReportingInsightsPage";
import {
  POS_SESSION_STORAGE_KEYS,
  resolvePosOperatorRole,
} from "../../../shared/config/posSession";
import { onPosBranchUpdated, readActivePosBranchId, type PosBranch } from "../../../shared/config/posBranch";
import { PosBranchApi } from "../../../shared/api/PosBranchApi";
import { FetchHttpClient } from "../../../../../core/api/FetchHttpClient";
import { POS_V2_PATHS } from "../../../routing/PosV2Paths";
import { combineTopItems, loadAllTicketPages, type TopChartItem } from "./reportingAggregation";
import "./PosV2ReportingPage.css";

const API_BASE_URL = getPosApiBaseUrl();
const TOKEN_KEY = POS_SESSION_STORAGE_KEYS.token;
const BUSINESS_ID_KEY = POS_SESSION_STORAGE_KEYS.businessId;

const dateFormatter = new Intl.DateTimeFormat("es-MX", { dateStyle: "medium", timeStyle: "short" });
const BRAND_PURPLE = "#6d01d1";
const BRAND_VIOLET = "#7c3aed";
const BRAND_ORCHID = "#9333ea";
const BRAND_LAVENDER = "#a78bfa";
const BRAND_SOFT = "#c4b5fd";
const BRAND_INDIGO = "#4c1d95";

const RANGE_OPTIONS: Array<{ value: ReportRange; label: string }> = [
  { value: "DAY", label: "Hoy" },
  { value: "WEEK", label: "Semana" },
  { value: "MONTH", label: "Mes" },
  { value: "YEAR", label: "Año" },
];

const PAYMENT_OPTIONS: Array<{ value: "TODOS" | "EFECTIVO" | "TARJETA"; label: string }> = [
  { value: "TODOS", label: "Todos" },
  { value: "EFECTIVO", label: "Efectivo" },
  { value: "TARJETA", label: "Tarjeta" },
];
const DEFAULT_SUMMARY: ReportSummaryViewModel = {
  balance: 0,
  income: 0,
  earnings: 0,
  averageSale: 0,
  totalSales: 0,
  cashSalesPercentage: 0,
  cardSalesPercentage: 0,
  bestSeller: "Sin datos",
  bestCategory: "Sin datos",
};

ChartJS.defaults.color = "#8F8998";
ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, ArcElement, BarElement, Tooltip, Legend, Filler);

type ToastState = { type: "success" | "error"; message: string } | null;

type TrendPoint = IncomePoint & {
  widthPercentage: number;
  deltaLabel: string;
};

const clampPercentage = (value: number): number => {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Number(value.toFixed(1))));
};

const normalizeSeries = (series: IncomePoint[]): TrendPoint[] => {
  if (series.length === 0) return [];

  const highestAmount = Math.max(...series.map((point) => Math.abs(Number(point.amount) || 0)), 1);

  return series.map((point, index) => {
    const currentAmount = Number(point.amount) || 0;
    const previousAmount = index > 0 ? Number(series[index - 1]?.amount || 0) : currentAmount;
    const difference = currentAmount - previousAmount;

    return {
      ...point,
      widthPercentage: Math.max((Math.abs(currentAmount) / highestAmount) * 100, 8),
      deltaLabel: index === 0 ? "Base" : `${difference >= 0 ? "+" : ""}${moneyFormatter.format(difference)}`,
    };
  });
};

const formatDate = (value: string): string => {
  if (!value) return "Sin fecha";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return dateFormatter.format(parsed);
};

const toDateInput = (date: Date): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const initialSalesDates = () => {
  const today = new Date();
  return { from: toDateInput(new Date(today.getFullYear(), today.getMonth(), 1)), to: toDateInput(today) };
};

const getSafeSession = () => {
  const token = (window.localStorage.getItem(TOKEN_KEY) ?? "").trim();
  const businessId = Number(window.localStorage.getItem(BUSINESS_ID_KEY) ?? "");

  return {
    token,
    businessId,
    role: resolvePosOperatorRole(token),
    hasSession: token.length > 0 && Number.isFinite(businessId) && businessId > 0,
  };
};


const combineReportSummaries = (rows: ReportSummaryViewModel[]): ReportSummaryViewModel => {
  if (rows.length === 0) return DEFAULT_SUMMARY;

  const income = rows.reduce((sum, row) => sum + Number(row.income || 0), 0);
  const earnings = rows.reduce((sum, row) => sum + Number(row.earnings || 0), 0);
  const balance = rows.reduce((sum, row) => sum + Number(row.balance || 0), 0);
  const totalSales = rows.reduce((sum, row) => sum + Number(row.totalSales || 0), 0);

  const cashTransactions = rows.reduce(
    (sum, row) => sum + (Number(row.cashSalesPercentage || 0) / 100) * Number(row.totalSales || 0),
    0,
  );
  const cardTransactions = rows.reduce(
    (sum, row) => sum + (Number(row.cardSalesPercentage || 0) / 100) * Number(row.totalSales || 0),
    0,
  );

  return {
    balance,
    income,
    earnings,
    averageSale: totalSales > 0 ? income / totalSales : 0,
    totalSales,
    cashSalesPercentage: totalSales > 0 ? (cashTransactions / totalSales) * 100 : 0,
    cardSalesPercentage: totalSales > 0 ? (cardTransactions / totalSales) * 100 : 0,
    bestSeller: "Sin datos",
    bestCategory: "Sin datos",
  };
};

const combineIncomeSeries = (sets: IncomePoint[][]): IncomePoint[] => {
  const byDate = new Map<string, number>();

  for (const series of sets) {
    for (const point of series) {
      byDate.set(
        point.dateLabel,
        (byDate.get(point.dateLabel) ?? 0) + Number(point.amount || 0),
      );
    }
  }

  return Array.from(byDate.entries())
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([dateLabel, amount]) => ({ dateLabel, amount }));
};

export const PosV2ReportingPage = () => {
  const [session] = useState(() => getSafeSession());
  const [reportBranches, setReportBranches] = useState<PosBranch[]>([]);
  const [reportBranchId, setReportBranchId] = useState(() => readActivePosBranchId(session.businessId) || -1);
  const [branchesLoading, setBranchesLoading] = useState(false);
  const [branchError, setBranchError] = useState<string | null>(null);

  const [selectedRange, setRange] = useState<ReportRange>("MONTH");
  const [paymentFilter, setPaymentFilter] = useState<"TODOS" | "EFECTIVO" | "TARJETA">("TODOS");
  const [summary, setSummary] = useState<ReportSummaryViewModel>(DEFAULT_SUMMARY);
  const [series, setSeries] = useState<IncomePoint[]>([]);
  const [sales, setSales] = useState<ReportSale[]>([]);
  const [selectedPoint, setSelectedPoint] = useState<TrendPoint | null>(null);
  const [cancellationRevision,setCancellationRevision]=useState(0);
  const [cancelOrderId,setCancelOrderId] = useState<number|null>(null);
  const [loading, setLoading] = useState(false);
  const [salesLoading, setSalesLoading] = useState(false);
  const [topChartsLoading, setTopChartsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastState>(null);
  const [topProducts, setTopProducts] = useState<TopChartItem[]>([]);
  const [topEmployees, setTopEmployees] = useState<TopChartItem[]>([]);
  const [topCustomers, setTopCustomers] = useState<TopChartItem[]>([]);
  const [selectedTableRange, setTableRange] = useState<ReportRange>("DAY");
  const [salesQuery, setSalesQuery] = useState("");
  const [salesStatus, setSalesStatus] = useState<"TODOS" | "PEDIDO" | "ENTREGADO" | "CANCELADO">("TODOS");
  const [selectedSalesDates, setSalesDates] = useState(initialSalesDates);
  const [salesTickets, setSalesTickets] = useState<SalesTicket[]>([]);
  const [salesTicketsLoading, setSalesTicketsLoading] = useState(false);
  const [salesTicketsPage, setSalesTicketsPage] = useState(1);
  const [salesTicketsTotalPages, setSalesTicketsTotalPages] = useState(1);
  const [salesTicketsTotalItems, setSalesTicketsTotalItems] = useState(0);
  const dayOnly = useDayOnlyReports(session.businessId, session.token);
  const today = mexicoReportDate();
  const dayDates = useMemo(() => ({from: today, to: today}), [today]);
  const range = dayOnly ? "DAY" : selectedRange;
  const tableRange = dayOnly ? "DAY" : selectedTableRange;
  const salesDates = dayOnly ? dayDates : selectedSalesDates;
  const rangeOptions = dayOnly ? RANGE_OPTIONS.slice(0, 1) : RANGE_OPTIONS;
  const reportRequestRef = useRef(0);
  const salesRequestRef = useRef(0);
  const topChartsRequestRef = useRef(0);
  const salesTicketsRequestRef = useRef(0);

  const { reportingPage } = useMemo(() => {
    const factory = new ModernSystemsFactory(API_BASE_URL);
    return {
      reportingPage: factory.createPosReportingPage(),
    };
  }, []);

  const branchApi = useMemo(
    () => new PosBranchApi(new FetchHttpClient(API_BASE_URL)),
    [],
  );

  const businessId = session.businessId;
  const cleanToken = session.token;
  const hasBusinessId = session.hasSession;
  const hasToken = session.hasSession;
  const isAdmin = session.role === "admin";
  const navigate = useNavigate();

  const isAllBranches = isAdmin && reportBranchId === 0;

  const selectedReportBranch = useMemo(
    () => reportBranches.find((branch) => branch.id === reportBranchId) ?? null,
    [reportBranchId, reportBranches],
  );

  const reportBranchIds = useMemo(() => {
    if (isAllBranches) {
      return reportBranches.map((branch) => branch.id);
    }

    return reportBranchId > 0 ? [reportBranchId] : [];
  }, [isAllBranches, reportBranchId, reportBranches]);

  const selectedBranchLabel = isAllBranches
    ? "Todas las sucursales"
    : selectedReportBranch?.name ?? "Sucursal activa";

  const showToast = useCallback((type: "success" | "error", message: string) => {
    setToast({ type, message });
  }, []);

  useEffect(() => {
    if (!toast) return;

    const timeout = window.setTimeout(() => setToast(null), 3400);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  useEffect(() => onPosBranchUpdated((branch) => {
    if (branch.businessId === businessId) setReportBranchId(branch.id);
  }), [businessId]);

  useEffect(() => {
    ++reportRequestRef.current;
    ++salesRequestRef.current;
    ++topChartsRequestRef.current;
    ++salesTicketsRequestRef.current;
    setSummary(DEFAULT_SUMMARY);
    setSeries([]);
    setSales([]);
    setTopProducts([]);
    setTopEmployees([]);
    setTopCustomers([]);
    setSalesTickets([]);
    setSalesTicketsPage(1);
    setSalesTicketsTotalPages(0);
    setSalesTicketsTotalItems(0);
    setSelectedPoint(null);
  }, [reportBranchId]);

  const loadReporting = useCallback(async () => {
    if (!hasBusinessId) {
      setError("No hay sesión activa para consultar reportes.");
      return;
    }

    const reportRequestId = reportRequestRef.current + 1;
    reportRequestRef.current = reportRequestId;
    setLoading(true);
    setError(null);

    try {
      if (reportBranchIds.length === 0) {
        setSummary(DEFAULT_SUMMARY);
        setSeries([]);
        return;
      }

      const summaryPromise = Promise.all(
        reportBranchIds.map((branchId) =>
          reportingPage.loadSummary(businessId, range, cleanToken, branchId),
        ),
      ).then(combineReportSummaries);

      const incomePromise = Promise.all(
        reportBranchIds.map((branchId) =>
          reportingPage.loadIncomeSeries(businessId, range, cleanToken, branchId),
        ),
      ).then(combineIncomeSeries);

      const [summaryResult, incomeResult] = await Promise.allSettled([
        summaryPromise,
        incomePromise,
      ]);

      if (reportRequestRef.current !== reportRequestId) {
        return;
      }

      setSummary(summaryResult.status === "fulfilled" ? summaryResult.value : DEFAULT_SUMMARY);
      setSeries(incomeResult.status === "fulfilled" ? incomeResult.value : []);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "No se pudieron cargar los reportes.";
      if (reportRequestRef.current === reportRequestId) {
        setError(message);
        showToast("error", message);
      }
    } finally {
      if (reportRequestRef.current === reportRequestId) {
        setLoading(false);
      }
    }
  }, [businessId, cleanToken, hasBusinessId, reportBranchIds, reportingPage, range, showToast]);

  const loadSales = useCallback(async () => {
    if (!hasBusinessId || !hasToken) {
      setSales([]);
      return;
    }

    const salesRequestId = salesRequestRef.current + 1;
    salesRequestRef.current = salesRequestId;
    setSalesLoading(true);
    try {
      if (reportBranchIds.length === 0) {
        setSales([]);
        return;
      }

      const detailSets = await Promise.all(
        reportBranchIds.map((branchId) =>
          reportingPage.loadSalesDetails(
            businessId,
            tableRange,
            paymentFilter,
            cleanToken,
            branchId,
          ),
        ),
      );

      if (salesRequestRef.current !== salesRequestId) {
        return;
      }

      setSales(
        detailSets
          .flat()
          .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()),
      );
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "No se pudieron cargar ventas detalladas.";
      if (salesRequestRef.current === salesRequestId) {
        showToast("error", message);
      }
    } finally {
      if (salesRequestRef.current === salesRequestId) {
        setSalesLoading(false);
      }
    }
  }, [businessId, cleanToken, hasBusinessId, hasToken, paymentFilter, reportBranchIds, reportingPage, tableRange, showToast]);

  const loadTopCharts = useCallback(async () => {
    if (!hasBusinessId || !hasToken) {
      setTopProducts([]);
      setTopEmployees([]);
      setTopCustomers([]);
      return;
    }

    const requestId = topChartsRequestRef.current + 1;
    topChartsRequestRef.current = requestId;
    setTopChartsLoading(true);

    try {
      if (reportBranchIds.length === 0) {
        setTopProducts([]);
        setTopEmployees([]);
        setTopCustomers([]);
        return;
      }

      const [productSets, employeeSets, customerSets] = await Promise.all([
        Promise.all(
          reportBranchIds.map((branchId) =>
            reportingPage.loadProductsLeaderboard(businessId, range, cleanToken, branchId),
          ),
        ),
        Promise.all(
          reportBranchIds.map((branchId) =>
            reportingPage.loadEmployeesLeaderboard(businessId, range, cleanToken, branchId),
          ),
        ),
        Promise.all(
          reportBranchIds.map((branchId) =>
            reportingPage.loadCustomersLeaderboard(businessId, range, cleanToken, branchId),
          ),
        ),
      ]);

      if (topChartsRequestRef.current !== requestId) {
        return;
      }

      const combinedProducts = combineTopItems(productSets);
      const combinedEmployees = combineTopItems(employeeSets);
      const combinedCustomers = combineTopItems(customerSets);

      setTopProducts(combinedProducts);
      setTopEmployees(combinedEmployees);
      setTopCustomers(combinedCustomers);
      setSummary((previous) => ({
        ...previous,
        bestSeller:
          previous.bestSeller !== "Sin datos"
            ? previous.bestSeller
            : combinedProducts[0]?.name ?? "Sin datos",
      }));
    } catch (cause) {
      if (topChartsRequestRef.current === requestId) {
        setTopProducts([]);
        setTopEmployees([]);
        setTopCustomers([]);
        showToast("error", cause instanceof Error ? cause.message : "No se pudieron cargar gráficas avanzadas.");
      }
    } finally {
      if (topChartsRequestRef.current === requestId) {
        setTopChartsLoading(false);
      }
    }
  }, [businessId, cleanToken, hasBusinessId, hasToken, range, reportBranchIds, reportingPage, showToast]);

  const loadSalesTickets = useCallback(async () => {
    if (!hasBusinessId || !hasToken) return;
    if (!salesDates.from || !salesDates.to || salesDates.from > salesDates.to) {
      showToast("error", "Selecciona un rango de fechas válido.");
      return;
    }

    const requestId = ++salesTicketsRequestRef.current;
    setSalesTicketsLoading(true);
    try {
      if (reportBranchIds.length === 0) {
        setSalesTickets([]);
        setSalesTicketsTotalPages(0);
        setSalesTicketsTotalItems(0);
        return;
      }

      const timezone =
        Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Mexico_City";

      if (isAllBranches) {
        const ticketSets = await Promise.all(
          reportBranchIds.map((branchId) =>
            loadAllTicketPages((page, pageSize) =>
              reportingPage.loadSalesTicketsByDateRange(
                businessId,
                salesDates.from,
                salesDates.to,
                timezone,
                page,
                pageSize,
                cleanToken,
                branchId,
              ),
            ),
          ),
        );

        if (salesTicketsRequestRef.current !== requestId) return;

        const merged = ticketSets
          .flat()
          .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

        const pageSize = 50;
        const totalItems = merged.length;
        const totalPages = totalItems > 0 ? Math.ceil(totalItems / pageSize) : 0;
        const start = (salesTicketsPage - 1) * pageSize;

        setSalesTickets(merged.slice(start, start + pageSize));
        setSalesTicketsTotalPages(totalPages);
        setSalesTicketsTotalItems(totalItems);
      } else {
        const result = await reportingPage.loadSalesTicketsByDateRange(
          businessId,
          salesDates.from,
          salesDates.to,
          timezone,
          salesTicketsPage,
          50,
          cleanToken,
          reportBranchIds[0],
        );

        if (salesTicketsRequestRef.current !== requestId) return;
        setSalesTickets(result.items);
        setSalesTicketsTotalPages(result.pagination.totalPages);
        setSalesTicketsTotalItems(result.pagination.totalItems);
      }
    } catch (cause) {
      if (salesTicketsRequestRef.current === requestId) {
        setSalesTickets([]);
        showToast("error", cause instanceof Error ? cause.message : "No se pudo cargar el reporte de ventas.");
      }
    } finally {
      if (salesTicketsRequestRef.current === requestId) setSalesTicketsLoading(false);
    }
  }, [businessId, cleanToken, hasBusinessId, hasToken, isAllBranches, reportBranchIds, reportingPage, salesDates, salesTicketsPage, showToast]);

  useEffect(() => {
    if (!session.hasSession || !isAdmin) {
      return;
    }

    let cancelled = false;
    setBranchesLoading(true);
    setBranchError(null);

    branchApi
      .list(cleanToken)
      .then((branches) => {
        if (cancelled) return;

        setReportBranches(branches);

        const globalBranchId = readActivePosBranchId(businessId);
        const fallback =
          branches.find((branch) => branch.id === globalBranchId) ??
          branches.find((branch) => branch.isMain) ??
          branches[0] ??
          null;

        setReportBranchId((current) => {
          if (current === 0) {
            return 0;
          }

          const selectedExists = branches.some((branch) => branch.id === current);
          return selectedExists ? current : fallback?.id ?? 0;
        });
      })
      .catch((cause) => {
        if (cancelled) return;
        setBranchError(
          cause instanceof Error
            ? cause.message
            : "No se pudieron cargar las sucursales para reportes.",
        );
      })
      .finally(() => {
        if (!cancelled) {
          setBranchesLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    branchApi,
    businessId,
    cleanToken,
    isAdmin,
    session.hasSession,
  ]);

  useEffect(() => {
    const hasValidScope =
      reportBranchId > 0 ||
      (isAdmin && reportBranchId === 0 && reportBranches.length > 0);

    if (hasBusinessId && hasValidScope) {
      loadReporting();
    }
  }, [hasBusinessId, isAdmin, loadReporting, reportBranchId, reportBranches.length]);

  useEffect(() => {
    loadSales();
  }, [loadSales]);

  useEffect(() => {
    loadTopCharts();
  }, [loadTopCharts]);

  useEffect(() => {
    loadSalesTickets();
  }, [loadSalesTickets]);

  const trendData = useMemo(() => normalizeSeries(series), [series]);

  const derivedKpis = useMemo(
    () => ({
      margin: summary.income > 0 ? clampPercentage((summary.earnings / summary.income) * 100) : 0,
      cashRatio: clampPercentage(summary.cashSalesPercentage),
      cardRatio: clampPercentage(summary.cardSalesPercentage),
    }),
    [summary],
  );

  const trendChartData = useMemo(() => ({
    labels: trendData.map((point) => point.dateLabel || "Sin fecha"),
    datasets: [
      {
        label: "Ingresos",
        data: trendData.map((point) => Number(point.amount) || 0),
        borderColor: BRAND_VIOLET,
        backgroundColor: "rgba(109, 1, 209, 0.16)",
        tension: 0.35,
        pointRadius: 3,
        pointHoverRadius: 5,
        fill: true,
      },
    ],
  }), [trendData]);

  const paymentChartData = useMemo(() => ({
    labels: ["Efectivo", "Tarjeta"],
    datasets: [
      {
        data: [derivedKpis.cashRatio || 0, derivedKpis.cardRatio || 0],
        backgroundColor: [BRAND_VIOLET, BRAND_SOFT],
        borderWidth: 0,
      },
    ],
  }), [derivedKpis.cardRatio, derivedKpis.cashRatio]);

  const lineChartOptions = useMemo(() => ({
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { display: false },
    },
    scales: {
      x: { grid: { display: false } },
      y: {
        ticks: {
          callback: (value: string | number) => moneyFormatter.format(Number(value) || 0),
        },
      },
    },
  }), []);

  const doughnutOptions = useMemo(() => ({
    responsive: true,
    maintainAspectRatio: false,
    cutout: "68%",
    plugins: {
      legend: { display: true },
    },
  }), []);

  const quantityBarOptions = useMemo(() => ({
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { display: false },
    },
    scales: {
      x: { grid: { display: false }, ticks: { color: "#8F8998" } },
      y: {
        beginAtZero: true,
        ticks: {
          callback: (value: string | number) => `${Number(value) || 0} u.`,
        },
      },
    },
  }), []);

  const fallbackTopProducts = useMemo(() => {
    const grouped = new Map<string, number>();
    for (const sale of sales) {
      const key = (sale.productName || "Sin detalle").trim();
      grouped.set(key, (grouped.get(key) ?? 0) + (Number(sale.quantity) || 0));
    }
    return Array.from(grouped.entries())
      .map(([name, quantity]) => ({ name, quantity }))
      .sort((a, b) => b.quantity - a.quantity)
      .slice(0, 5);
  }, [sales]);

  const displayTopProducts = topProducts.length > 0 ? topProducts : fallbackTopProducts;
  const hasOverviewValues = summary.income > 0 || summary.earnings > 0 || summary.averageSale > 0;

  const topProductsChartData = useMemo(() => ({
    labels: displayTopProducts.map((item, index) => item.name || `Producto ${index + 1}`),
    datasets: [
      {
        label: "Productos más vendidos",
        data: displayTopProducts.map((item) => item.quantity),
        borderRadius: 8,
        borderSkipped: false,
        backgroundColor: [BRAND_PURPLE, BRAND_VIOLET, BRAND_ORCHID, BRAND_LAVENDER, BRAND_SOFT],
      },
    ],
  }), [displayTopProducts]);

  const topEmployeesChartData = useMemo(() => ({
    labels: topEmployees.map((item, index) => item.name || `Empleado ${index + 1}`),
    datasets: [
      {
        label: "Ventas por empleado",
        data: topEmployees.map((item) => item.quantity),
        backgroundColor: [BRAND_INDIGO, BRAND_PURPLE, BRAND_VIOLET, BRAND_ORCHID, BRAND_LAVENDER],
        borderWidth: 0,
      },
    ],
  }), [topEmployees]);

  const topCustomersChartData = useMemo(() => ({
    labels: topCustomers.map((item, index) => item.name || `Cliente ${index + 1}`),
    datasets: [
      {
        label: "Ventas por cliente",
        data: topCustomers.map((item) => item.quantity),
        borderRadius: 8,
        borderSkipped: false,
        backgroundColor: [BRAND_ORCHID, BRAND_VIOLET, BRAND_PURPLE, BRAND_LAVENDER, BRAND_SOFT],
      },
    ],
  }), [topCustomers]);

  const businessOverviewData = useMemo(() => ({
    labels: ["Ingresos", "Ganancia", "Ticket promedio"],
    datasets: [
      {
        data: [summary.income, summary.earnings, summary.averageSale],
        backgroundColor: [BRAND_VIOLET, BRAND_PURPLE, BRAND_LAVENDER],
        borderWidth: 0,
      },
    ],
  }), [summary.averageSale, summary.earnings, summary.income]);

  const filteredSales = useMemo(() => {
    const query = salesQuery.trim().toLowerCase();

    return sales.filter((sale) => {
      const normalizedStatus = sale.status.toUpperCase().trim();
      const matchesStatus = salesStatus === "TODOS" ? true : normalizedStatus === salesStatus;

      if (!matchesStatus) return false;
      if (!query) return true;

      const searchable = `${sale.productName} ${sale.address} ${sale.status}`.toLowerCase();
      return searchable.includes(query);
    });
  }, [sales, salesQuery, salesStatus]);

  const salesTotals = useMemo(() => ({
    totalRows: filteredSales.length,
    totalAmount: filteredSales.reduce((acc, sale) => acc + (Number(sale.total) || 0), 0),
  }), [filteredSales]);

  const salesStatusChartData = useMemo(() => {
    const order = filteredSales.filter((sale) => sale.status.toUpperCase().trim() === "PEDIDO").length;
    const delivered = filteredSales.filter((sale) => sale.status.toUpperCase().trim() === "ENTREGADO").length;
    const canceled = filteredSales.filter((sale) => sale.status.toUpperCase().trim() === "CANCELADO").length;
    return {
      labels: ["Pedido", "Entregado", "Cancelado"],
      datasets: [
        {
          label: "Estado de pedidos",
          data: [order, delivered, canceled],
          backgroundColor: [BRAND_ORCHID, BRAND_PURPLE, "#ef4444"],
          borderWidth: 0,
        },
      ],
    };
  }, [filteredSales]);

  const exportSalesCsv = () => {
    if (filteredSales.length === 0) {
      showToast("error", "No hay filas para exportar.");
      return;
    }

    const headers = ["Producto", "Dirección", "Fecha", "Cantidad", "Monto", "Estado"];
    const rows = filteredSales.map((sale) => [
      sale.productName,
      sale.address,
      formatDate(sale.date),
      String(sale.quantity),
      String(Number(sale.total).toFixed(2)),
      sale.status,
    ]);

    const csv = [headers, ...rows]
      .map((line) => line.map((item) => `"${String(item).replace(/"/g, '""')}"`).join(","))
      .join("\n");

    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const now = new Date();
    const yyyy = now.getFullYear();
    const mm = String(now.getMonth() + 1).padStart(2, "0");
    const dd = String(now.getDate()).padStart(2, "0");
    link.href = url;
    link.download = `reporte-ventas-v2-${yyyy}${mm}${dd}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    showToast("success", "CSV exportado correctamente.");
  };

  const setQuickSalesRange = (period: ReportRange) => {
    const today = new Date();
    const from = period === "DAY"
      ? today
      : period === "MONTH"
        ? new Date(today.getFullYear(), today.getMonth(), 1)
        : period === "WEEK"
          ? new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6)
          : new Date(today.getFullYear(), 0, 1);
    setSalesTicketsPage(1);
    setSalesDates({ from: toDateInput(from), to: toDateInput(today) });
  };

  const exportSalesTicketsCsv = () => {
    if (salesTickets.length === 0) return;
    const rows = salesTickets.map((sale) => [
      sale.id,
      formatDate(sale.date),
      sale.paymentMethod,
      sale.employeeName ?? "",
      sale.customerName ?? "",
      sale.products.map((product) => `${product.quantity}x ${product.itemName}`).join(" | "),
      sale.discountApplied,
      sale.taxesApplied,
      sale.total,
      sale.currency,
    ]);
    const csv = [["Ticket", "Fecha", "Pago", "Empleado", "Cliente", "Productos", "Descuento", "Impuestos", "Total", "Moneda"], ...rows]
      .map((row) => row.map((value) => `"${String(value).replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const url = URL.createObjectURL(new Blob([`\ufeff${csv}`], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `reporte-ventas-${salesDates.from}-${salesDates.to}-pagina-${salesTicketsPage}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    showToast("success", "Reporte de ventas exportado.");
  };

  const reprintTicket = async (sale: SalesTicket) => {
    const printWindow = window.open("", "_blank", "width=520,height=800");
    if (!printWindow) {
      showToast("error", "Permite ventanas emergentes para reimprimir el ticket.");
      return;
    }
    printWindow.document.write('<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Cargando ticket</title></head><body><p role="status">Cargando detalle de la venta…</p></body></html>');
    printWindow.document.close();
    try {
      const http = new FetchHttpClient(API_BASE_URL);
      const [ticket, business] = await Promise.all([
        loadReportTicket(http, sale, cleanToken),
        http.request<Record<string, unknown>>({ method: "GET", path: `business/${businessId}`, token: cleanToken, branchId: sale.branchId }),
      ]);
      if (printWindow.closed) return;
      const html = renderReportTicket(ticket, business, readTicketCustomization(businessId), getDefaultPosPrinter(readPosPrinters())?.paperMm ?? "80");
      printWindow.document.open();
      printWindow.document.write(html);
      printWindow.document.close();
      printWindow.focus();
    } catch (cause) {
      printWindow.close();
      showToast("error", cause instanceof Error ? cause.message : "No se pudo cargar el detalle de la venta para reimprimir.");
    }
  };
  if (!session.hasSession) {
    return (
      <PosV2Shell title="Reportes" >
        <section className="pos-v2-reporting">
          <section className="pos-v2-reporting__session-empty">
            <h2>Sesión requerida</h2>
            <p>Inicia sesión en POS v2 para ver reportes y gráficas.</p>
            <button type="button" onClick={() => navigate(POS_V2_PATHS.login)}>Ir a iniciar sesión</button>
          </section>
        </section>
      </PosV2Shell>
    );
  }

  return (
    <PosV2Shell title="Reportes">
      <section className="pos-v2-reporting">
        <header className="pos-v2-reporting__header">
          <div>
            <h2>Reportes</h2>
            {isAdmin ? <Link to="/pos/intelligence">Análisis del negocio →</Link> : null}
          </div>
          <div className="pos-v2-reporting__filters">
            {isAdmin ? (
              <label className="pos-v2-reporting__branch-filter">
                Sucursal
                {branchesLoading ? <LoadingSkeleton variant="inline" label="Cargando opciones" /> : null}<select
                  value={reportBranchId}
                  onChange={(event) => {
                    setReportBranchId(Number(event.target.value));
                    setSalesTicketsPage(1);
                  }}
                  disabled={branchesLoading || reportBranches.length === 0}
                >
                  {branchesLoading ? <option value={reportBranchId}>Cargando sucursales…</option> : null}
                  {!branchesLoading && reportBranches.length === 0 ? <option value={reportBranchId}>Sin sucursales</option> : null}
                  {!branchesLoading && reportBranches.length > 0 ? (
                    <option value={0}>Todas las sucursales</option>
                  ) : null}
                  {reportBranches.map((branch) => (
                    <option key={branch.id} value={branch.id}>
                      {branch.name}{branch.isMain ? " · Principal" : ""}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}

            <label>
              Rango
              <select value={range} onChange={(event) => setRange(event.target.value as ReportRange)}>
                {rangeOptions.map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </select>
            </label>
          </div>
        </header>

        <div className="pos-v2-reporting__scope">
          <span>Reporte de:</span>
          <strong>{selectedBranchLabel}</strong>
          <small>
            {isAllBranches
              ? `Consolidado de ${reportBranches.length} sucursales`
              : isAdmin
                ? "Vista administrativa por sucursal"
                : "Sucursal operativa actual"}
          </small>
        </div>

        {branchError ? <p className="pos-v2-reporting__error">{branchError}</p> : null}
        {error ? <p className="pos-v2-reporting__error">{error}</p> : null}
        {toast ? <p className={`pos-v2-reporting__toast is-${toast.type}`}>{toast.message}</p> : null}

        <section className="pos-v2-reporting__metrics" aria-label="Resumen del periodo" aria-busy={loading}>
          {[{label:"Ingresos",value:moneyFormatter.format(summary.income)},{label:"Ganancia",value:moneyFormatter.format(summary.earnings)},{label:"Ticket promedio",value:moneyFormatter.format(summary.averageSale)},{label:"Ventas",value:String(summary.totalSales)},{label:"Balance",value:moneyFormatter.format(summary.balance)}].map(metric=><article key={metric.label}><span>{metric.label}</span><strong>{loading?<SkeletonText />:metric.value}</strong></article>)}
        </section>
        <section className="pos-v2-reporting__content">



          <article className="pos-v2-reporting__card">
            <header>
              <h3>Top productos</h3>
              <HiMiniCube aria-hidden="true" />
            </header>
            {topChartsLoading ? <div className="pos-v2-reporting__mini-line rvk-layout-skeleton__chart" aria-hidden="true" /> : null}
            {!topChartsLoading && displayTopProducts.length === 0 ? <p className="is-empty">Sin datos de productos para este rango.</p> : null}
            {!topChartsLoading && displayTopProducts.length > 0 ? (
              <>
                {topProducts.length === 0 ? <p className="pos-v2-reporting__hint">Mostrando estimación con ventas del periodo seleccionado.</p> : null}
                <div className="pos-v2-reporting__mini-line"><Bar data={topProductsChartData} options={quantityBarOptions} /></div>
              </>
            ) : null}
          </article>

          <article className="pos-v2-reporting__card">
            <header>
              <h3>Ventas por empleado</h3>
              <HiMiniUser aria-hidden="true" />
            </header>
            {topChartsLoading ? <div className="pos-v2-reporting__mini-line rvk-layout-skeleton__chart" aria-hidden="true" /> : null}
            {!topChartsLoading && topEmployees.length === 0 ? <p className="is-empty">Sin datos de empleados para este rango.</p> : null}
            {!topChartsLoading && topEmployees.length > 0 ? <div className="pos-v2-reporting__mini-line"><Doughnut data={topEmployeesChartData} options={doughnutOptions} /></div> : null}
          </article>

          <article className="pos-v2-reporting__card">
            <header>
              <h3>Ventas por cliente</h3>
              <HiMiniUserGroup aria-hidden="true" />
            </header>
            {topChartsLoading ? <div className="pos-v2-reporting__mini-line rvk-layout-skeleton__chart" aria-hidden="true" /> : null}
            {!topChartsLoading && topCustomers.length === 0 ? <p className="is-empty">Sin datos de clientes para este rango.</p> : null}
            {!topChartsLoading && topCustomers.length > 0 ? <div className="pos-v2-reporting__mini-line"><Bar data={topCustomersChartData} options={quantityBarOptions} /></div> : null}
          </article>

          <article className="pos-v2-reporting__card">
            <header>
              <h3>Estado de pedidos</h3>
              <HiMiniCube aria-hidden="true" />
            </header>
            {salesLoading ? <div className="pos-v2-reporting__doughnut rvk-layout-skeleton__chart" aria-hidden="true" /> : null}
            {!salesLoading && filteredSales.length === 0 ? <p className="is-empty">Sin pedidos para mostrar estatus.</p> : null}
            {!salesLoading && filteredSales.length > 0 ? <div className="pos-v2-reporting__doughnut"><Doughnut data={salesStatusChartData} options={doughnutOptions} /></div> : null}
          </article>

          <article className="pos-v2-reporting__card is-full">
            <header className="pos-v2-reporting__sales-header">
              <div>
                <h3>Reporte de ventas</h3>
                <span>Consulta, exporta y reimprime tickets por rango de fechas.</span>
              </div>
              <div className="pos-v2-reporting__sales-controls">
                <div className="pos-v2-reporting__payment-tabs" aria-label="Rangos rápidos">
                  {rangeOptions.map((option) => (
                    <button key={`sales-range-${option.value}`} type="button" onClick={() => setQuickSalesRange(option.value)} disabled={salesTicketsLoading}>
                      {option.label}
                    </button>
                  ))}
                </div>
                <label>
                  Desde
                  <input
                    type="date"
                    value={salesDates.from}
                    disabled={dayOnly}
                    max={salesDates.to}
                    onChange={(event) => {
                      setSalesTicketsPage(1);
                      setSalesDates((current) => ({ ...current, from: event.target.value }));
                    }}
                  />
                </label>
                <label>
                  Hasta
                  <input
                    type="date"
                    value={salesDates.to}
                    disabled={dayOnly}
                    min={salesDates.from}
                    onChange={(event) => {
                      setSalesTicketsPage(1);
                      setSalesDates((current) => ({ ...current, to: event.target.value }));
                    }}
                  />
                </label>
                <button type="button" onClick={exportSalesTicketsCsv} disabled={salesTicketsLoading || salesTickets.length === 0}>
                  Exportar CSV
                </button>
              </div>
            </header>
            <p className="pos-v2-reporting__table-summary">
              {salesTicketsTotalItems} tickets · Página {salesTicketsPage} de {Math.max(1, salesTicketsTotalPages)}
            </p>
            {salesTicketsLoading ? (
              <SkeletonRows label="Cargando ventas">
                  <div className="pos-v2-reporting__table-wrap">
                    <table className="pos-v2-reporting__table">
                      <thead>
                        <tr>
                          <th>
                            <SkeletonText />
                          </th>
                          <th>
                            <SkeletonText />
                          </th>
                          <th>
                            <SkeletonText />
                          </th>
                          <th>
                            <SkeletonText />
                          </th>
                          <th>
                            <SkeletonText />
                          </th>
                          <th>
                            <SkeletonText />
                          </th>
                          <th>
                            <SkeletonText />
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr>
                          <td>
                            <SkeletonText />
                          </td>
                          <td>
                            <SkeletonText />
                          </td>
                          <td>
                            <SkeletonText />
                          </td>
                          <td>
                            <SkeletonText />
                          </td>
                          <td>
                            <SkeletonText />
                          </td>
                          <td>
                            <SkeletonText />
                          </td>
                          <td>
                            <button type="button" disabled tabIndex={-1}>
                              <SkeletonText />
                            </button>
                          </td>
                        </tr>
                        <tr>
                          <td>
                            <SkeletonText />
                          </td>
                          <td>
                            <SkeletonText />
                          </td>
                          <td>
                            <SkeletonText />
                          </td>
                          <td>
                            <SkeletonText />
                          </td>
                          <td>
                            <SkeletonText />
                          </td>
                          <td>
                            <SkeletonText />
                          </td>
                          <td>
                            <button type="button" disabled tabIndex={-1}>
                              <SkeletonText />
                            </button>
                          </td>
                        </tr>
                        <tr>
                          <td>
                            <SkeletonText />
                          </td>
                          <td>
                            <SkeletonText />
                          </td>
                          <td>
                            <SkeletonText />
                          </td>
                          <td>
                            <SkeletonText />
                          </td>
                          <td>
                            <SkeletonText />
                          </td>
                          <td>
                            <SkeletonText />
                          </td>
                          <td>
                            <button type="button" disabled tabIndex={-1}>
                              <SkeletonText />
                            </button>
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </SkeletonRows>
            ) : null}
            {!salesTicketsLoading && salesTickets.length === 0 ? <p className="is-empty">No hay ventas en el rango seleccionado.</p> : null}
            {!salesTicketsLoading && salesTickets.length > 0 ? (
              <>
                <div className="pos-v2-reporting__table-wrap">
                  <table className="pos-v2-reporting__table">
                    <thead>
                      <tr><th>Ticket</th><th>Fecha</th><th>Pago</th><th>Empleado</th><th>Productos</th><th>Total</th><th>Acciones</th></tr>
                    </thead>
                    <tbody>
                      {salesTickets.map((sale) => (
                        <tr key={`${sale.type}-${sale.id}`}>
                          <td>#{sale.id}</td>
                          <td>{formatDate(sale.date)}</td>
                          <td>{sale.paymentMethod}</td>
                          <td>{sale.employeeName ?? "Sin empleado"}</td>
                          <td>{sale.products.map((product) => `${product.quantity}x ${product.itemName}`).join(", ") || "Sin detalle"}</td>
                          <td>{moneyFormatter.format(sale.total)}</td>
                          <td><button type="button" onClick={() => void reprintTicket(sale)}>Reimprimir</button>{sale.type.toUpperCase()==="ORDER"&&<button type="button" onClick={()=>setCancelOrderId(sale.id)}>Cancelar venta</button>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <nav className="pos-v2-reporting__pagination" aria-label="Paginación del reporte de ventas">
                  <button type="button" onClick={() => setSalesTicketsPage((page) => Math.max(1, page - 1))} disabled={salesTicketsPage <= 1}>Anterior</button>
                  <span>Página {salesTicketsPage} de {Math.max(1, salesTicketsTotalPages)}</span>
                  <button type="button" onClick={() => setSalesTicketsPage((page) => Math.min(salesTicketsTotalPages, page + 1))} disabled={salesTicketsPage >= salesTicketsTotalPages}>Siguiente</button>
                </nav>
              </>
            ) : null}
          </article>

          <article className="pos-v2-reporting__card is-full">
            <header className="pos-v2-reporting__sales-header">
              <h3>Reporte pedidos</h3>
              <div className="pos-v2-reporting__sales-controls">
                <label>
                  Periodo
                  <select value={tableRange} onChange={(event) => setTableRange(event.target.value as ReportRange)} disabled={salesLoading || !hasToken}>
                    {rangeOptions.map((option) => <option key={`table-${option.value}`} value={option.value}>{option.label}</option>)}
                  </select>
                </label>
                <div className="pos-v2-reporting__payment-tabs">
                  {PAYMENT_OPTIONS.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      className={paymentFilter === option.value ? "is-active" : ""}
                      onClick={() => setPaymentFilter(option.value)}
                      disabled={salesLoading || !hasToken}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
                <label>
                  Buscar
                  <input autoCorrect="on" spellCheck={true}
                    value={salesQuery}
                    onChange={(event) => setSalesQuery(event.target.value)}
                    placeholder="Producto, dirección o estado"
                    disabled={salesLoading || !hasToken}
                  />
                </label>
                <label>
                  Estado
                  <select value={salesStatus} onChange={(event) => setSalesStatus(event.target.value as "TODOS" | "PEDIDO" | "ENTREGADO" | "CANCELADO")}>
                    <option value="TODOS">Todos</option>
                    <option value="PEDIDO">Pedido</option>
                    <option value="ENTREGADO">Entregados</option>
                    <option value="CANCELADO">Cancelados</option>
                  </select>
                </label>
                <button type="button" onClick={exportSalesCsv} disabled={salesLoading || !hasToken || filteredSales.length === 0}>
                  Exportar CSV
                </button>
              </div>
            </header>
            <p className="pos-v2-reporting__table-summary">
              {salesTotals.totalRows} registros · Total {moneyFormatter.format(salesTotals.totalAmount)}
            </p>
            {!hasToken ? <p className="is-empty">Para ventas detalladas ingresa token POS v2.</p> : null}
            {hasToken && salesLoading ? (
              <SkeletonRows label="Cargando ventas">
                  <div className="pos-v2-reporting__table-wrap">
                    <table className="pos-v2-reporting__table">
                      <thead>
                        <tr>
                          <th>
                            <SkeletonText />
                          </th>
                          <th>
                            <SkeletonText />
                          </th>
                          <th>
                            <SkeletonText />
                          </th>
                          <th>
                            <SkeletonText />
                          </th>
                          <th>
                            <SkeletonText />
                          </th>
                          <th>
                            <SkeletonText />
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr>
                          <td>
                            <SkeletonText />
                          </td>
                          <td>
                            <SkeletonText />
                          </td>
                          <td>
                            <SkeletonText />
                          </td>
                          <td>
                            <SkeletonText />
                          </td>
                          <td>
                            <SkeletonText />
                          </td>
                          <td>
                            <span className="status">
                              <SkeletonText />
                            </span>
                          </td>
                        </tr>
                        <tr>
                          <td>
                            <SkeletonText />
                          </td>
                          <td>
                            <SkeletonText />
                          </td>
                          <td>
                            <SkeletonText />
                          </td>
                          <td>
                            <SkeletonText />
                          </td>
                          <td>
                            <SkeletonText />
                          </td>
                          <td>
                            <span className="status">
                              <SkeletonText />
                            </span>
                          </td>
                        </tr>
                        <tr>
                          <td>
                            <SkeletonText />
                          </td>
                          <td>
                            <SkeletonText />
                          </td>
                          <td>
                            <SkeletonText />
                          </td>
                          <td>
                            <SkeletonText />
                          </td>
                          <td>
                            <SkeletonText />
                          </td>
                          <td>
                            <span className="status">
                              <SkeletonText />
                            </span>
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </SkeletonRows>
            ) : null}
            {hasToken && !salesLoading && filteredSales.length === 0 ? <p className="is-empty">Sin ventas para este rango/filtro.</p> : null}
            {hasToken && filteredSales.length > 0 ? (
              <div className="pos-v2-reporting__table-wrap">
                <table className="pos-v2-reporting__table">
                  <thead>
                    <tr>
                      <th>Nombre del producto</th>
                      <th>Dirección</th>
                      <th>Fecha de encargo</th>
                      <th>Cantidad</th>
                      <th>Monto</th>
                      <th>Estado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredSales.slice(0, 30).map((sale) => (
                      <tr key={`${sale.type}-${sale.id}`}>
                        <td>{sale.productName}</td>
                        <td>{sale.address}</td>
                        <td>{formatDate(sale.date)}</td>
                        <td>{sale.quantity}</td>
                        <td>{moneyFormatter.format(sale.total)}</td>
                        <td>
                          <span
                            className={`status ${
                              sale.status.toUpperCase().includes("CANCEL")
                                ? "is-cancelled"
                                : sale.status.toUpperCase().includes("ENTREG")
                                  ? "is-success"
                                  : "is-pending"
                            }`}
                          >
                            {sale.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </article>


        </section>

        <OrderCancellationHistory token={cleanToken} revision={cancellationRevision} onSelect={setCancelOrderId}/>
        {cancelOrderId!==null&&<OrderCancellationDialog key={`${cleanToken}:${cancelOrderId}`} orderId={cancelOrderId} token={cleanToken} onClose={()=>setCancelOrderId(null)} onCancelled={()=>{setCancellationRevision(value=>value+1);void loadReporting();void loadSales();void loadTopCharts();void loadSalesTickets();}}/>}
        {selectedPoint ? (
          <section className="pos-v2-reporting__modal" role="dialog" aria-modal="true" aria-label="Detalle de punto de ingreso" onClick={() => setSelectedPoint(null)}>
            <article onClick={(event) => event.stopPropagation()}>
              <header>
                <h3>{selectedPoint.dateLabel}</h3>
                <button type="button" onClick={() => setSelectedPoint(null)} aria-label="Regresar al reporte">← Regresar</button>
              </header>
              <p>Monto: <strong>{moneyFormatter.format(selectedPoint.amount)}</strong></p>
              <p>Variación: <strong>{selectedPoint.deltaLabel}</strong></p>
            </article>
          </section>
        ) : null}
      </section>
    </PosV2Shell>
  );
};
