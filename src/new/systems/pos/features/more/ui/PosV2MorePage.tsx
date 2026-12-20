import {SkeletonRows, SkeletonText} from '../../../../../core/ui/LayoutSkeleton';
import {LoadingSkeleton} from "../../../../../core/ui/LoadingSkeleton";
import {usePosCrmVisibility} from "../../../shared/hooks/usePosCrmVisibility";
import { FiShoppingBag, FiMapPin, FiUsers, FiCreditCard, FiUserCheck, FiGift, FiCamera, FiPrinter, FiDollarSign, FiSettings, FiTrendingUp, FiHelpCircle, FiChevronRight } from "react-icons/fi";
import { ModernSystemsFactory } from "../../../../../index";
import { PosV2Shell } from "../../../shared/ui/PosV2Shell";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { QRCodeSVG } from "qrcode.react";
import { FiChevronDown } from "react-icons/fi";
import { MORE_MODULE_SECTIONS } from "../config/moreModules";
import {
  MoreModuleExecutionContext,
  MoreModuleLink,
} from "../model/MoreModule";
import { MoreModuleService } from "../services/MoreModuleService";
import { MoreModulePage } from "../pages/MoreModulePage";
import { getPosApiBaseUrl } from "../../../shared/config/posEnv";
import {
  clearPosSessionSnapshot,
  getPosAttendanceRole,
  isSalesOnlyOperator,
  readPosSessionSnapshot,
  resolvePosOperatorRole,
} from "../../../shared/config/posSession";
import { POS_V2_PATHS } from "../../../routing/PosV2Paths";
import { buildPosPublicCatalogUrl } from "../../../shared/config/posExternalLinks";
import {
  persistPosBranch,
  PosBranch,
  readPosBranchSnapshot,
} from "../../../shared/config/posBranch";
import { PosBranchApi } from "../../../shared/api/PosBranchApi";
import { FetchHttpClient } from "../../../../../core/api/FetchHttpClient";
import { onPosBusinessUpdated } from "../../../shared/config/posBusinessEvents";
import {
  fetchPosBusinessFeatures,
  isPosFeatureBlocked,
  isPosModuleBlocked,
  POS_FEATURES_UNKNOWN,
  PosBusinessFeatures,
} from "../../../shared/config/posFeatureFlags";
import {
  FeatureUnlockModal,
  type UnlockFeature,
} from "../../../shared/ui/FeatureUnlockModal";
import { usePlanActionGuard } from "../../../shared/hooks/usePlanActionGuard";
import { PlanUpgradeModal } from "../../../shared/ui/PlanUpgradeModal";
import { downloadProductsCatalogPdf } from "./productCatalogPdf";
import "./PosV2MorePage.css";

const MODULE_ICONS: Record<string, typeof FiSettings> = { "online-store": FiShoppingBag, branches: FiMapPin, customers: FiUsers, "pending-payments": FiCreditCard, attendance: FiUserCheck, employees: FiUserCheck, coupons: FiGift, visits: FiCamera, printers: FiPrinter, "cash-closing": FiDollarSign, settings: FiSettings, intelligence: FiTrendingUp, support: FiHelpCircle };
const API_BASE_URL = getPosApiBaseUrl();
const BANNER_COLORS = ["#4338CA", "#0EA5E9", "#059669", "#D946EF", "#F97316"];
const wrapBannerText = (value: string, lineLength: number, maxLines: number) => {
  const words = value.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  words.forEach((word) => {
    const current = lines.at(-1);
    if (!current || current.length + word.length + 1 > lineLength) {
      if (lines.length < maxLines) lines.push(word);
    } else {
      lines[lines.length - 1] = `${current} ${word}`;
    }
  });
  return lines;
};

type AddonOffer = {code: string; label: string; amount: number};
type AddonCharge = {billingMode?:"manual"|"prepaid"|"automatic";amount: number; periodEnd: number | null; status: string; cancelAtPeriodEnd: boolean};
type MonthlyBilling = {
  offers: AddonOffer[];
  previousPlan?:string;
  expiredAddons?:{code:string;units:number;periodEnd:number}[];
  manualGrants?:{code:string;units:number|null;expiresAt:string|null}[];
  subscriptions: (AddonCharge & {code: string; units: number; choices: AddonOffer[];
    next: {code: string; units: number; amount: number; effectiveAt: number | null} | null})[];
  billing: {plan: string; planAmount: number | null; planExpiresAt: string | null; recurringSubtotal: number; renewalEstimate?:number; terminalDebt?:{currency:string;amountCents:number;unpricedAttempts:number}[];
    crm: AddonCharge | null; usage: {employees: number; additionalBranches: number}} | null;
};

const addonPrice = (cents: number) => (cents / 100).toLocaleString("es-MX", {style: "currency", currency: "MXN"});
const addonDate = (timestamp: number) => new Date(timestamp * 1000).toLocaleDateString("es-MX", {timeZone: "America/Mexico_City"});
const addonLabel = (code: string) => code.startsWith("EMPLOYEES") ? "Empleados adicionales"
  : code === "BRANCH_1" ? "Sucursales adicionales" : "Alertas diarias";

export const PosV2MorePage = () => {
  const navigate = useNavigate();
  const [addonPurchaseOpen,setAddonPurchaseOpen]=useState(false);
  const [query, setQuery] = useState("");
  const [betaLoadingId, setBetaLoadingId] = useState<string | null>(null);
  const [betaResult, setBetaResult] = useState<{
    id: string;
    title: string;
    payload: string;
  } | null>(null);
  const [betaError, setBetaError] = useState<string>("");
  const [showSignOutConfirm, setShowSignOutConfirm] = useState(false);
  const [actionMessage, setActionMessage] = useState<string>("");
  const [features, setFeatures] =
    useState<PosBusinessFeatures>(POS_FEATURES_UNKNOWN);
  const [unlockModal, setUnlockModal] = useState<{
    title: string;
    message: string;
    buttonText: string;
    unlockFeature?: UnlockFeature;
  } | null>(null);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [showCatalogQr, setShowCatalogQr] = useState(false);
  const [catalogBranches, setCatalogBranches] = useState<PosBranch[]>([]);
  const [catalogBranchId, setCatalogBranchId] = useState(() => {
    const snapshot = readPosBranchSnapshot();
    return snapshot.branchId;
  });
  const [activeBranchId, setActiveBranchId] = useState(
    () => readPosBranchSnapshot().branchId,
  );
  const [catalogBranchesLoading, setCatalogBranchesLoading] = useState(false);
  const [catalogBranchesError, setCatalogBranchesError] = useState("");
  const [bannerTitle, setBannerTitle] = useState("Promo especial de la semana");
  const [bannerSubtitle, setBannerSubtitle] = useState("Escanea el QR y conoce el catálogo completo de nuestra tienda.");
  const [bannerCta, setBannerCta] = useState("Escanear QR");
  const [bannerColor, setBannerColor] = useState(BANNER_COLORS[0]);
  const [bannerImage, setBannerImage] = useState<string | null>(null);
  const bannerRef = useRef<SVGSVGElement | null>(null);
  const {
    runWithPlanAccess,
    blockedAction,
    closeBlockedActionModal,
    goToUpgradePlan,
    checkingPlanAccess,
  } = usePlanActionGuard();

  const modulePage = useMemo(
    () => new MoreModulePage(new MoreModuleService(API_BASE_URL)),
    [],
  );
  const productsService = useMemo(() => {
    const factory = new ModernSystemsFactory(API_BASE_URL);
    return factory.createPosProductsService();
  }, []);
  const sessionSnapshot = useMemo(() => readPosSessionSnapshot(), []);
  const crmVisible = usePosCrmVisibility(sessionSnapshot.businessId, sessionSnapshot.token);
  const addonApi = useMemo(() => new FetchHttpClient(API_BASE_URL), []);
  const [addons, setAddons] = useState<MonthlyBilling | null>(null);
  const [addonBusy, setAddonBusy] = useState(false);
  const [addonError, setAddonError] = useState("");
  const [addonMessage, setAddonMessage] = useState("");
  const [branchQuantity, setBranchQuantity] = useState(1);
  const [selectedEmployeePack, setSelectedEmployeePack] = useState("");
  useEffect(() => {
    const token = sessionSnapshot.token;
    if (!token || resolvePosOperatorRole(token) !== "admin") return;
    let mounted = true;
    void addonApi.request<MonthlyBilling>({method: "GET", path: "stripe/pos/addons/recurring", token})
      .then(result => {
        if (!mounted) return;
        setAddons(result);
        const branches = result.subscriptions.find(item => item.code === "BRANCH_1");
        if (branches) setBranchQuantity(branches.next?.units ?? branches.units);
      })
      .catch(() => { if (mounted) setAddons(null); });
    return () => { mounted = false; };
  }, [addonApi, sessionSnapshot.token]);

  const openAddon = async (code: string, action: "checkout" | "portal" | "change",
    quantity?: number, change?: {amount: number; units: number; currentUnits: number}) => {
    const billing = addons?.billing;
    if (billing && action === "checkout") {
      const offer = addons?.offers.find(item => item.code === code);
      if (offer) {
        const amount = offer.amount * (quantity ?? 1);
        const total = billing.planAmount === null ? null : billing.planAmount + billing.recurringSubtotal + amount;
        if (!window.confirm(`Complemento: ${addonPrice(amount)} MXN/mes.${total === null ? "" : ` Total mensual estimado: ${addonPrice(total)} MXN.`}`)) return;
      }
    }
    if (change) {
      const detail = change.units > change.currentUnits
        ? "Stripe cobrará hoy el ajuste proporcional. El cupo se habilitará al confirmar el pago."
        : "El cupo actual y su cobro se mantienen hasta tu próxima renovación.";
      const current = addons?.subscriptions.find(item =>
        code.startsWith("EMPLOYEES") ? item.code.startsWith("EMPLOYEES") : item.code === code);
      const total = billing && current && billing.planAmount !== null
        ? billing.planAmount + billing.recurringSubtotal - current.amount + change.amount : null;
      if (!window.confirm(`Nuevo importe del complemento: ${addonPrice(change.amount)} MXN/mes.${total === null ? "" : ` Total mensual estimado: ${addonPrice(total)} MXN.`} ${detail}`)) return;
    }
    setAddonBusy(true);
    setAddonError("");
    setAddonMessage("");
    try {
      const result = await addonApi.request<{url?: string; effectiveAt?: number}>({
        method: "POST", path: `stripe/pos/addons/recurring/${action}`,
        token: sessionSnapshot.token, body: {code, quantity},
      });
      if (action === "change") {
        setAddonMessage(result.effectiveAt
          ? `Cambio programado para el ${addonDate(result.effectiveAt)}.`
          : "Cambio enviado. El cupo se actualiza al confirmar el pago.");
        setAddons(await addonApi.request<MonthlyBilling>({
          method: "GET", path: "stripe/pos/addons/recurring", token: sessionSnapshot.token,
        }));
        setSelectedEmployeePack("");
        return;
      }
      const url = new URL(result.url ?? "");
      if (url.protocol !== "https:" || !["checkout.stripe.com", "billing.stripe.com"].includes(url.hostname)) {
        throw new Error("Stripe devolvió una dirección de pago inválida.");
      }
      window.location.assign(url.href);
    } catch (error) {
      setAddonError(error instanceof Error ? error.message : "No se pudo abrir Stripe.");
    } finally {
      setAddonBusy(false);
    }
  };
  const branchApi = useMemo(
    () => new PosBranchApi(new FetchHttpClient(API_BASE_URL)),
    [],
  );
  const isSalesOnlyUser = useMemo(
    () => isSalesOnlyOperator(sessionSnapshot.token),
    [sessionSnapshot.token],
  );
  const allowedModuleIdsForSalesOnly = useMemo(() => new Set(["printers", "settings", "cash-closing", "attendance", "support"]), []);

  const selectedCatalogBranch = useMemo(
    () =>
      catalogBranches.find((branch) => branch.id === catalogBranchId) ??
      catalogBranches.find((branch) => branch.isMain) ??
      catalogBranches[0] ??
      null,
    [catalogBranchId, catalogBranches],
  );

  const catalogUrl = useMemo(
    () =>
      buildPosPublicCatalogUrl(
        sessionSnapshot.businessId,
        selectedCatalogBranch?.slug || null,
      ),
    [selectedCatalogBranch?.slug, sessionSnapshot.businessId],
  );

  const catalogBranchLabel =
    selectedCatalogBranch?.name ||
    selectedCatalogBranch?.slug ||
    "Principal";

  const selectedCatalogEnabled =
    selectedCatalogBranch?.catalogEnabled !== false;
  const bannerTitleLines = wrapBannerText(bannerTitle || "Promo especial", 29, 2);
  const bannerSubtitleLines = wrapBannerText(
    bannerSubtitle || "Escanea el QR para conocer más productos.",
    58,
    2,
  );
  const attendanceVisible = Boolean(getPosAttendanceRole(sessionSnapshot.token));
  const allItems = useMemo(() => {
    const items = MORE_MODULE_SECTIONS.flatMap((section) => section.items).filter(item =>
      (item.id !== "crm" || crmVisible === true) && (item.id !== "attendance" || attendanceVisible));
    if (!isSalesOnlyUser) return items;
    return items.filter((item) => allowedModuleIdsForSalesOnly.has(item.id));
  }, [allowedModuleIdsForSalesOnly, isSalesOnlyUser, crmVisible, attendanceVisible]);
  const isReadyModule = (item: MoreModuleLink): boolean =>
    item.status === "available" ||
    (item.actionType === "beta-action" &&
      modulePage.supportsInlineExecution(item.id));
  const normalizedQuery = query.trim().toLowerCase();

  const filteredSections = useMemo(() => {
    return MORE_MODULE_SECTIONS.map((section) => {
      const items = section.items.filter((item) => {
        if (item.id === "attendance" && !attendanceVisible) return false;
        if (item.id === "crm" && crmVisible !== true) return false;
        if (item.id === "intelligence" && resolvePosOperatorRole(sessionSnapshot.token) !== "admin") return false;
        const matchesRole =
          !isSalesOnlyUser || allowedModuleIdsForSalesOnly.has(item.id);
        const matchesStatus = isReadyModule(item);
        const matchesQuery =
          normalizedQuery.length === 0
            ? true
            : `${item.title} ${item.description}`
                .toLowerCase()
                .includes(normalizedQuery);

        return matchesRole && matchesStatus && matchesQuery;
      });

      return { ...section, items };
    }).filter((section) => section.items.length > 0);
  }, [
    crmVisible,
    attendanceVisible,
    allowedModuleIdsForSalesOnly,
    isSalesOnlyUser,
    normalizedQuery,
    modulePage,
  ]);

  useEffect(() => {
    if (!sessionSnapshot.token || !sessionSnapshot.businessId) {
      setCatalogBranches([]);
      setCatalogBranchId(0);
      return;
    }

    let cancelled = false;

    setCatalogBranchesLoading(true);
    setCatalogBranchesError("");

    branchApi
      .list(sessionSnapshot.token)
      .then((branches) => {
        if (cancelled) return;

        setCatalogBranches(branches);

        const activeSnapshot = readPosBranchSnapshot();
        const activeBranch =
          branches.find((branch) => branch.id === activeSnapshot.branchId) ??
          branches.find((branch) => branch.isMain) ??
          branches[0] ??
          null;

        setActiveBranchId(activeBranch?.id ?? 0);
        if (activeBranch && activeBranch.id !== activeSnapshot.branchId) {
          persistPosBranch(activeBranch);
        }

        setCatalogBranchId((current) => {
          if (branches.some((branch) => branch.id === current)) {
            return current;
          }

          if (
            activeSnapshot.businessId === sessionSnapshot.businessId &&
            branches.some((branch) => branch.id === activeSnapshot.branchId)
          ) {
            return activeSnapshot.branchId;
          }

          return (
            branches.find((branch) => branch.isMain)?.id ??
            branches[0]?.id ??
            0
          );
        });
      })
      .catch((cause) => {
        if (cancelled) return;

        setCatalogBranches([]);
        setCatalogBranchesError(
          cause instanceof Error
            ? cause.message
            : "No fue posible cargar las sucursales.",
        );
      })
      .finally(() => {
        if (!cancelled) {
          setCatalogBranchesLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    branchApi,
    sessionSnapshot.businessId,
    sessionSnapshot.token,
  ]);

  useEffect(() => {
    if (!sessionSnapshot.token || !sessionSnapshot.businessId) return;

    const loadBusinessState = () => {
      fetchPosBusinessFeatures(
        sessionSnapshot.businessId,
        sessionSnapshot.token,
        API_BASE_URL,
      )
        .then(setFeatures)
        .catch(() => setFeatures(POS_FEATURES_UNKNOWN));
    };

    loadBusinessState();

    return onPosBusinessUpdated((detail) => {
      if (detail.businessId !== sessionSnapshot.businessId) return;
      loadBusinessState();
    });
  }, [sessionSnapshot.businessId, sessionSnapshot.token]);

  useEffect(() => {
    if (!actionMessage) return;
    const timeout = window.setTimeout(() => setActionMessage(""), 2800);
    return () => window.clearTimeout(timeout);
  }, [actionMessage]);

  useEffect(() => {
    if (!showSignOutConfirm) return;

    const onEsc = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setShowSignOutConfirm(false);
      }
    };

    window.addEventListener("keydown", onEsc);
    return () => window.removeEventListener("keydown", onEsc);
  }, [showSignOutConfirm]);

  useEffect(() => {
    if (!showCatalogQr) return;
    const previousOverflow = document.body.style.overflow;
    const onEsc = (event: KeyboardEvent) => {
      if (event.key === "Escape") setShowCatalogQr(false);
    };
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onEsc);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onEsc);
    };
  }, [showCatalogQr]);

  const handleSignOut = () => {
    clearPosSessionSnapshot();
    navigate(POS_V2_PATHS.login);
  };

  const copyCatalogUrl = async () => {
    if (!selectedCatalogBranch) {
      setActionMessage("Selecciona una sucursal para copiar su catálogo.");
      return;
    }

    if (!selectedCatalogEnabled) {
      setActionMessage(
        `El catálogo público de ${catalogBranchLabel} está desactivado.`,
      );
      return;
    }

    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(catalogUrl);
      } else {
        const helper = document.createElement("textarea");
        helper.value = catalogUrl;
        helper.setAttribute("readonly", "true");
        helper.style.position = "absolute";
        helper.style.left = "-9999px";
        document.body.appendChild(helper);
        helper.select();
        document.execCommand("copy");
        document.body.removeChild(helper);
      }

      setActionMessage("Enlace del catálogo copiado.");
    } catch {
      setActionMessage(
        "No pudimos copiar el enlace. Puedes seleccionarlo y copiarlo.",
      );
    }
  };

  const chooseBannerImage = (file?: File) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setBannerImage(String(reader.result || ""));
    reader.readAsDataURL(file);
  };

  const downloadCatalogBanner = () => {
    if (!bannerRef.current) return;
    const svg = new XMLSerializer().serializeToString(bannerRef.current);
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
    const image = new window.Image();
    image.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = 1440;
        canvas.height = 840;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Canvas no disponible");
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        const link = document.createElement("a");
        link.href = canvas.toDataURL("image/png");
        link.download = `banner-catalogo-${sessionSnapshot.businessId}.png`;
        document.body.appendChild(link);
        link.click();
        link.remove();
      } catch {
        setActionMessage("No fue posible generar la imagen promocional.");
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      setActionMessage("No fue posible generar la imagen promocional.");
    };
    image.src = url;
  };
  const currentPlanName = useMemo(() => {
    const remotePlan = features.plan?.trim();

    if (remotePlan) {
      return remotePlan;
    }

    try {
      return window.localStorage.getItem("plan")?.trim() || "No disponible";
    } catch {
      return "No disponible";
    }
  }, [features.plan]);

  const openChangePlanModal = () => {
    setUnlockModal({
      title: "Cambia tu plan",
      message: `Tu negocio está actualmente en el plan ${currentPlanName}. Sube de plan para desbloquear más capacidad, catálogo en línea y más herramientas.`,
      buttonText: "Continuar al pago",
      unlockFeature: "Catalog",
    });
  };

  const downloadProductsPdf = async () =>
    runWithPlanAccess("products.printPdf", async () => {
      if (!sessionSnapshot.token || !sessionSnapshot.businessId) {
        setActionMessage("Inicia sesión para descargar el PDF de productos.");
        return;
      }

      setPdfLoading(true);
      setActionMessage("Preparando PDF de productos...");

      try {
        const products = await productsService.listReallyAllProducts(
          sessionSnapshot.businessId,
          sessionSnapshot.token,
        );
        if (products.length === 0) {
          setActionMessage(
            "No encontramos productos disponibles para descargar en PDF.",
          );
          return;
        }
        await downloadProductsCatalogPdf(products, API_BASE_URL);
        setActionMessage(
          `PDF de productos descargado (${products.length} productos).`,
        );
      } catch (cause) {
        setActionMessage(
          cause instanceof Error
            ? cause.message
            : "No fue posible descargar el PDF de productos.",
        );
      } finally {
        setPdfLoading(false);
      }
    });

  const openUnlockModal = (
    title: string,
    message: string,
    buttonText: string,
    unlockFeature?: UnlockFeature,
  ) => {
    setUnlockModal({ title, message, buttonText, unlockFeature });
  };

  const changeActiveBranch = (branchId: number) => {
    const branch = catalogBranches.find((item) => item.id === branchId);
    if (!branch) return;
    persistPosBranch(branch);
    setActiveBranchId(branch.id);
    setCatalogBranchId(branch.id);
    setActionMessage(`Sucursal activa: ${branch.name}.`);
  };

  const getLockedModule = (
    item: MoreModuleLink,
  ): {
    title: string;
    message: string;
    buttonText: string;
    unlockFeature?: UnlockFeature;
  } | null => {
    if (item.id === "sales" && isPosModuleBlocked(features)) {
      return {
        title: "Ventas bloqueadas",
        message:
          "Activa las ventas para registrar compras y cobrar a tus clientes.",
        buttonText: "Activar ventas",
        unlockFeature: "Pos",
      };
    }

    if (
      (item.id === "online-store" || item.id === "catalog-settings") &&
      isPosFeatureBlocked(features.catalog)
    ) {
      return {
        title: "Desbloquea tu tienda en línea",
        message:
          "Activa el catálogo para vender en línea, mostrar tus productos y recibir pedidos desde tu tienda digital.",
        buttonText: "Desbloquear catálogo",
        unlockFeature: "Catalog",
      };
    }

    if (
      (item.id === "coupons" ||
        item.id === "visits" ||
        item.id === "loyalty") &&
      isPosFeatureBlocked(features.fidelity)
    ) {
      return {
        title: "Activa las recompensas para clientes",
        message:
          "Crea cupones, registra visitas y premia a tus clientes frecuentes.",
        buttonText: "Activar recompensas",
        unlockFeature: "Fidelity",
      };
    }

    return null;
  };

  const runBetaAction = async (item: MoreModuleLink) => {
    const context: MoreModuleExecutionContext = readPosSessionSnapshot();

    setBetaLoadingId(item.id);
    setBetaError("");
    setBetaResult(null);
    try {
      const result = await modulePage.execute(item.id, item.title, context);
      setBetaResult({
        id: item.id,
        title: item.title,
        payload: JSON.stringify(result.payload, null, 2),
      });
    } catch (cause) {
      setBetaError(
        cause instanceof Error
          ? cause.message
          : "No pudimos completar la acción. Inténtalo de nuevo.",
      );
    } finally {
      setBetaLoadingId(null);
    }
  };

  const openAllowedModule = async (item: MoreModuleLink) => {
    const lockedModule = getLockedModule(item);
    if (lockedModule) {
      openUnlockModal(
        lockedModule.title,
        lockedModule.message,
        lockedModule.buttonText,
        lockedModule.unlockFeature,
      );
      return;
    }

    if (item.id === "cash-closing") {
      navigate(POS_V2_PATHS.cashClosing);
      return;
    }

    const shouldRunInline =
      item.actionType === "beta-action" &&
      modulePage.supportsInlineExecution(item.id);
    if (shouldRunInline) {
      await runBetaAction(item);
      return;
    }

    navigate(item.path);
  };

  const openModule = async (item: MoreModuleLink) => {
    await openAllowedModule(item);
  };

  return (
    <PosV2Shell
      title="Más"
      subtitle="Administra tu negocio"
    >
      <section className="pos-v2-more">

        <section className="pos-v2-more__branch-switcher" aria-label="Sucursal operativa">
          <div>
            <strong>Sucursal operativa</strong>
            <span>Sucursal seleccionada para trabajar.</span>
          </div>
          {catalogBranchesLoading ? <LoadingSkeleton variant="inline" label="Cargando opciones" /> : null}<select
            value={activeBranchId || ""}
            onChange={(event) => changeActiveBranch(Number(event.target.value))}
            disabled={catalogBranchesLoading || catalogBranches.length === 0}
            aria-label="Cambiar sucursal operativa"
          >
            {catalogBranchesLoading ? <option value="">Cargando sucursales…</option> : null}
            {!catalogBranchesLoading && catalogBranches.length === 0 ? (
              <option value="">Sin sucursales disponibles</option>
            ) : null}
            {catalogBranches.map((branch) => (
              <option key={branch.id} value={branch.id}>
                {branch.name}{branch.isMain ? " · Principal" : ""}
              </option>
            ))}
          </select>
        </section>
        {addons?.billing && (
          <section className="pos-v2-more__plan-banner" aria-label="Resumen mensual del plan">
            <div>
              <h3>Mi plan y complementos</h3>
              <p>Plan {addons.billing.plan} · {addons.billing.planAmount === null ? "Sin precio mensual de referencia" : `${addonPrice(addons.billing.planAmount)} MXN de referencia`}</p>
              {addons.billing.planExpiresAt && <p>Vigencia del plan base: {addons.billing.planExpiresAt.slice(0, 10)}</p>}
              <p>En uso: {addons.billing.usage.employees} empleados y {addons.billing.usage.additionalBranches} sucursales adicionales a la matriz.</p>
              {addons.billing.terminalDebt?.map(debt=><p key={debt.currency}>Saldo pendiente de Tap to Pay: <strong>{addonPrice(debt.amountCents)} {debt.currency}</strong>. Se suma al renovar. {debt.unpricedAttempts>0 ? `${debt.unpricedAttempts} intento(s) sin costo confirmado; no se cobran.` : ""}</p>)}
              <p>Suscripciones automáticas anteriores: <strong>{addonPrice(addons.billing.recurringSubtotal)} MXN/mes</strong></p>
              {addons.billing.planAmount !== null && <p>
                Referencia para renovar la selección anterior: <strong>{addonPrice(addons.billing.renewalEstimate ?? (addons.billing.planAmount + addons.billing.recurringSubtotal))} MXN/mes estimados</strong>
              </p>}
              <small>El plan se paga cuando tú decidas. Al vencer vuelves a Gratuito; al pagar podrás ajustar tu selección anterior.</small>
              {addons.billing.crm && <p>
                CRM · {addonPrice(addons.billing.crm.amount)} MXN/mes
                {addons.billing.crm.periodEnd && ` · ${addons.billing.crm.cancelAtPeriodEnd ? "Termina" : "Renueva"} el ${addonDate(addons.billing.crm.periodEnd)}`}
              </p>}
              <p role="note">Eliminar empleados o sucursales no reembolsa el periodo ya pagado. No se generan cobros nuevos por eliminar o conservar registros.</p>
              <button type="button" className="pos-v2-more__plan-primary" onClick={openChangePlanModal}>Revisar plan y complementos antes de pagar</button>
              {['ESSENTIAL','START','PRO'].includes(addons.billing.plan)&&<button type="button" className="pos-v2-more__plan-primary" onClick={()=>setAddonPurchaseOpen(true)}>Agregar complementos ahora</button>}
              <FeatureUnlockModal open={addonPurchaseOpen} onClose={()=>setAddonPurchaseOpen(false)} addonCapability="*" onPaymentSuccess={()=>window.location.reload()}/>
              {addons.manualGrants?.filter(grant=>grant.code!=='POS_PURCHASED_CFDI').map(grant=><p key={grant.code}>{grant.code==='POS_EXTRA_EMPLOYEES'?`${grant.units} empleados adicionales`:grant.code==='POS_EXTRA_BRANCHES'?`${grant.units} sucursales adicionales`:grant.code==='POS_DAILY_ALERTS'?'Alertas diarias':grant.code==='POS_EXTRA_CATALOG_AI'?`${grant.units} productos IA`:'CRM'} · Activado por administración{grant.expiresAt?' · Vigente hasta '+grant.expiresAt.slice(0,10):' · Sin vencimiento'}</p>)}
              {addons.expiredAddons?.map(item=><p key={"expired-"+item.code}>{addonLabel(item.code)} · Vencido el {addonDate(item.periodEnd)}. Sus registros se conservan; puedes reactivarlos al renovar.</p>)}
              {addons.subscriptions.map(item => {
                const branches = item.code === "BRANCH_1";
                const employees = item.code.startsWith("EMPLOYEES");
                const selected = item.choices.find(choice => choice.code === (branches ? item.code : selectedEmployeePack));
                const units = branches ? branchQuantity : Number(selectedEmployeePack.split("_")[1]);
                const amount = selected ? selected.amount * (branches ? units : 1) : 0;
                const pending = Boolean(item.next);
                return (
                  <div key={item.code}>
                    <h4>{addonLabel(item.code)}{branches || employees ? ` · ${item.units} contratados` : ""}</h4>
                    <p>{item.billingMode==='manual'?'Activado por administración':item.billingMode==='prepaid'?'Periodo pagado':addonPrice(item.amount)+' MXN/mes'}
                      {item.periodEnd && ` · ${item.billingMode==='prepaid'||item.billingMode==='manual'?"Vigente hasta":"Renueva"} el ${addonDate(item.periodEnd)}`}
                    </p>
                    {item.next && <p>
                      Cambio a {item.next.units} · {addonPrice(item.next.amount)} MXN/mes
                      {item.next.effectiveAt ? ` a partir del ${addonDate(item.next.effectiveAt)}` : " al confirmar el ajuste"}
                    </p>}
                    {(branches || employees) && !pending && !item.cancelAtPeriodEnd && item.status === "active" && <>
                      {branches ? <label>
                        Nuevo cupo de sucursales
                        <input type="number" min={1} max={100} value={branchQuantity}
                          onChange={event => setBranchQuantity(Number(event.target.value))} />
                      </label> : <label>
                        Nuevo paquete de empleados
                        <select value={selectedEmployeePack} onChange={event => setSelectedEmployeePack(event.target.value)}>
                          <option value="">Selecciona el paquete</option>
                          {item.choices.filter(choice => choice.code !== item.code).map(choice =>
                            <option value={choice.code} key={choice.code}>{choice.label} · {addonPrice(choice.amount)} MXN/mes</option>)}
                        </select>
                      </label>}
                      <button type="button" className="pos-v2-more__plan-primary"
                        disabled={addonBusy || !selected || !Number.isInteger(units) || units < 1 || units > 100 || units === item.units}
                        onClick={() => selected && void openAddon(selected.code, "change", branches ? units : undefined, {amount, units, currentUnits: item.units})}>
                        Cambiar a {addonPrice(amount)} MXN/mes
                      </button>
                    </>}
                    <>{(!item.billingMode||item.billingMode==='automatic')&&<button className="pos-v2-more__plan-primary" type="button" disabled={addonBusy} onClick={()=>void openAddon(item.code,"portal")}>Administrar suscripción anterior en Stripe</button>}</>
                  </div>
                );
              })}
              {addonError && <p role="alert">{addonError}</p>}
              {addonMessage && <p role="status">{addonMessage}</p>}
            </div>
          </section>
        )}
        <section className="pos-v2-more__plan-banner" aria-label="Cambiar plan">
          <div>
            <span className="pos-v2-more__plan-eyebrow">Plan actual</span><h3>Cambiar de plan</h3>

            <p>
              Plan actual: <strong>{currentPlanName}</strong>.
            </p>
          </div>

          <button
            type="button"
            className="pos-v2-more__plan-primary"
            onClick={openChangePlanModal}
          >
            Ver planes
          </button>
        </section>

        {filteredSections.map((section) => (
          <section
            key={section.title}
            className={`pos-v2-more__section${section.title === "Mi negocio" ? " pos-v2-more__section--primary" : ""}`}
            aria-label={section.title}
          >
            <div className="pos-v2-more__section-head">
              <h3>{section.title}</h3>
              <p>{section.subtitle}</p>
            </div>
            <div className="pos-v2-more__grid">
              {section.items.map((item) => (
                <div key={`${section.title}-${item.id}`} className="pos-v2-more__module-row">
                  <button type="button" className="pos-v2-more__module-link"
                    onClick={() => void openModule(item)} disabled={betaLoadingId === item.id}>
                    <span className="pos-v2-more__module-icon" aria-hidden="true">{(() => { const Icon = MODULE_ICONS[item.id] || FiSettings; return <Icon size={24} />; })()}</span><span>{betaLoadingId === item.id ? <LoadingSkeleton variant="inline" label="Cargando…" /> : item.title}</span>
                    <FiChevronRight className="pos-v2-more__module-chevron" aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          </section>
        ))}

        <section
          className="pos-v2-more__quick-tools"
          aria-label="Herramientas rápidas"
        >
          <div className="pos-v2-more__section-head">
            <h3>Comparte tu catálogo</h3>
            <p>Enlaces, QR y material para tus clientes.</p>
          </div>
          <div id="catalog-tools" className="pos-v2-more__catalog-copy">
            <div className="pos-v2-more__catalog-heading">
              <div>
                <strong>Catálogos por sucursal</strong>
                <span>
                  Abre, copia o genera el QR del catálogo público de cada sucursal.
                </span>
              </div>

              {catalogBranches.length > 1 ? (
                <span className="pos-v2-more__catalog-count">
                  {catalogBranches.length} sucursales
                </span>
              ) : null}
            </div>

            {catalogBranchesLoading ? (
              <div className="pos-v2-more__catalog-status"><SkeletonRows count={1} label="Cargando sucursales…">
                  <div className="pos-v2-more__catalog-branches">
                    <button className="pos-v2-more__catalog-branch" type="button" disabled tabIndex={-1}>
                      <span className="pos-v2-more__catalog-branch-name">
                        <small>
                          <SkeletonText />
                        </small>
                      </span>
                      <span className="pos-v2-more__catalog-branch-state">
                        <SkeletonText />
                      </span>
                      <small className="pos-v2-more__catalog-branch-url">
                        <SkeletonText />
                      </small>
                    </button>
                    <button className="pos-v2-more__catalog-branch" type="button" disabled tabIndex={-1}>
                      <span className="pos-v2-more__catalog-branch-name">
                        <small>
                          <SkeletonText />
                        </small>
                      </span>
                      <span className="pos-v2-more__catalog-branch-state">
                        <SkeletonText />
                      </span>
                      <small className="pos-v2-more__catalog-branch-url">
                        <SkeletonText />
                      </small>
                    </button>
                    <button className="pos-v2-more__catalog-branch" type="button" disabled tabIndex={-1}>
                      <span className="pos-v2-more__catalog-branch-name">
                        <small>
                          <SkeletonText />
                        </small>
                      </span>
                      <span className="pos-v2-more__catalog-branch-state">
                        <SkeletonText />
                      </span>
                      <small className="pos-v2-more__catalog-branch-url">
                        <SkeletonText />
                      </small>
                    </button>
                  </div>
                </SkeletonRows></div>
            ) : null}

            {catalogBranchesError ? (
              <div className="pos-v2-more__catalog-status is-error">
                {catalogBranchesError}
              </div>
            ) : null}

            {!catalogBranchesLoading && !catalogBranchesError && catalogBranches.length === 0 ? (
              <div className="pos-v2-more__catalog-status">
                No hay sucursales disponibles.
              </div>
            ) : null}

            {catalogBranches.length > 0 ? (
              <>
                <div
                  className="pos-v2-more__catalog-branches"
                  role="list"
                  aria-label="Catálogos por sucursal"
                >
                  {catalogBranches.map((branch) => {
                    const branchUrl = buildPosPublicCatalogUrl(
                      sessionSnapshot.businessId,
                      branch.slug || null,
                    );
                    const selected = branch.id === selectedCatalogBranch?.id;

                    return (
                      <button
                        key={branch.id}
                        type="button"
                        role="listitem"
                        className={`pos-v2-more__catalog-branch${selected ? " is-active" : ""}`}
                        onClick={() => setCatalogBranchId(branch.id)}
                      >
                        <span className="pos-v2-more__catalog-branch-name">
                          {branch.name}
                          {branch.isMain ? (
                            <small>Principal</small>
                          ) : null}
                        </span>

                        <span
                          className={`pos-v2-more__catalog-branch-state${
                            branch.catalogEnabled ? " is-enabled" : " is-disabled"
                          }`}
                        >
                          {branch.catalogEnabled ? "Publicado" : "Desactivado"}
                        </span>

                        <small className="pos-v2-more__catalog-branch-url">
                          {branch.slug
                            ? `/${branch.slug}`
                            : branchUrl}
                        </small>
                      </button>
                    );
                  })}
                </div>

                <label htmlFor="public-catalog-branch">
                  Catálogo seleccionado
                </label>
                <select
                  id="public-catalog-branch"
                  className="pos-v2-more__catalog-select"
                  value={selectedCatalogBranch?.id ?? ""}
                  onChange={(event) =>
                    setCatalogBranchId(Number(event.target.value))
                  }
                >
                  {catalogBranches.map((branch) => (
                    <option key={branch.id} value={branch.id}>
                      {branch.name}
                      {branch.isMain ? " · Principal" : ""}
                      {!branch.catalogEnabled ? " · Catálogo desactivado" : ""}
                    </option>
                  ))}
                </select>

                <label htmlFor="public-catalog-url">
                  URL pública de catálogo · {catalogBranchLabel}
                </label>
                <input
                  id="public-catalog-url"
                  value={catalogUrl}
                  readOnly
                />

                {!selectedCatalogEnabled ? (
                  <div className="pos-v2-more__catalog-status is-warning">
                    El catálogo de <strong>{catalogBranchLabel}</strong> está
                    desactivado. Actívalo en Sucursales antes de compartirlo.
                  </div>
                ) : null}

                <div className="pos-v2-more__quick-tools-grid">
                  <button
                    type="button"
                    disabled={!selectedCatalogBranch || !selectedCatalogEnabled}
                    onClick={() => {
                      if (isPosFeatureBlocked(features.catalog)) {
                        openUnlockModal(
                          "Desbloquea tu tienda en línea",
                          "Activa el catálogo para vender en línea, mostrar tus productos y recibir pedidos desde tu tienda digital.",
                          "Desbloquear catálogo",
                          "Catalog",
                        );
                        return;
                      }

                      if (!selectedCatalogBranch || !selectedCatalogEnabled) {
                        return;
                      }

                      window.open(
                        catalogUrl,
                        "_blank",
                        "noopener,noreferrer",
                      );
                    }}
                  >
                    Abrir catálogo
                  </button>

                  <button
                    type="button"
                    disabled={!selectedCatalogBranch || !selectedCatalogEnabled}
                    onClick={() => void copyCatalogUrl()}
                  >
                    Copiar URL
                  </button>

                  <button
                    type="button"
                    disabled={!selectedCatalogBranch || !selectedCatalogEnabled}
                    onClick={() => setShowCatalogQr(true)}
                  >
                    Generar imagen QR
                  </button>
                </div>
              </>
            ) : null}
            {showCatalogQr ? (
              <div className="pos-v2-more__banner-modal-backdrop" role="presentation" onMouseDown={(event) => {
                if (event.target === event.currentTarget) setShowCatalogQr(false);
              }}>
                <div className="pos-v2-more__banner-modal" role="dialog" aria-modal="true" aria-labelledby="catalog-banner-title">
                  <header className="pos-v2-more__banner-modal-header">
                    <div>
                      <h4 id="catalog-banner-title">Imagen para compartir tu catálogo</h4>
                      <p>Edita los textos directamente sobre la imagen.</p>
                    </div>
                    <button type="button" className="pos-v2-more__banner-close" onClick={() => setShowCatalogQr(false)} aria-label="Cerrar creador de imagen">×</button>
                  </header>
                  <div className="pos-v2-more__banner-toolbar">
                    <div className="pos-v2-more__banner-colors" aria-label="Color de la imagen">
                      {BANNER_COLORS.map((color) => (
                        <button key={color} type="button" className={bannerColor === color ? "is-active" : ""} style={{ backgroundColor: color }} onClick={() => setBannerColor(color)} aria-label={`Usar color ${color}`} />
                      ))}
                    </div>
                    <div className="pos-v2-more__banner-image-actions">
                      <label>Elegir imagen<input type="file" accept="image/*" onChange={(event) => chooseBannerImage(event.target.files?.[0])} /></label>
                      {bannerImage ? <button type="button" onClick={() => setBannerImage(null)}>Quitar imagen</button> : null}
                    </div>
                  </div>
                  <div className="pos-v2-more__banner-stage">
                    <svg ref={bannerRef} className="pos-v2-more__catalog-banner" viewBox="0 0 720 420" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Vista previa de la imagen promocional">
                  <defs>
                    <linearGradient id="catalog-banner-gradient" x1="0" y1="0" x2="1" y2="1">
                      <stop offset="0" stopColor={bannerImage ? "#111827" : bannerColor} stopOpacity={bannerImage ? ".2" : "1"} />
                      <stop offset="1" stopColor="#111827" stopOpacity={bannerImage ? ".9" : "1"} />
                    </linearGradient>
                    <clipPath id="catalog-banner-clip"><rect width="720" height="420" rx="24" /></clipPath>
                  </defs>
                  <g clipPath="url(#catalog-banner-clip)">
                    <rect width="720" height="420" fill={bannerColor} />
                    {bannerImage ? <image href={bannerImage} width="720" height="420" preserveAspectRatio="xMidYMid slice" /> : null}
                    <rect width="720" height="420" fill="url(#catalog-banner-gradient)" />
                    <rect x="32" y="28" width="148" height="34" rx="17" fill="#fff" fillOpacity=".2" />
                    <text x="106" y="50" fill="#fff" fontSize="15" fontWeight="700" textAnchor="middle">Catálogo digital</text>
                    <text x="688" y="50" fill="#E5E7EB" fontSize="15" fontWeight="700" textAnchor="end">{features.businessName || "Mi negocio"}</text>
                    <text className="pos-v2-more__banner-export-text" x="32" y="120" fill="#fff" fontFamily="Arial, sans-serif" fontSize="42" fontWeight="800">
                      {bannerTitleLines.map((line, index) => <tspan key={line} x="32" dy={index === 0 ? 0 : 48}>{line}</tspan>)}
                    </text>
                    <text className="pos-v2-more__banner-export-text" x="32" y={bannerTitleLines.length > 1 ? 226 : 178} fill="#F3F4F6" fontFamily="Arial, sans-serif" fontSize="20">
                      {bannerSubtitleLines.map((line, index) => <tspan key={line} x="32" dy={index === 0 ? 0 : 28}>{line}</tspan>)}
                    </text>
                    <rect x="32" y="258" width="656" height="132" rx="18" fill="#fff" fillOpacity=".16" />
                    <rect x="48" y="270" width="108" height="108" rx="12" fill="#fff" />
                    <g transform="translate(54 276)"><QRCodeSVG value={catalogUrl} size={96} level="M" /></g>
                    <rect x="182" y="278" width="474" height="48" rx="10" fill="#fff" />
                    <text className="pos-v2-more__banner-export-text" x="419" y="309" fill="#111827" fontSize="19" fontWeight="700" textAnchor="middle">{bannerCta || "Escanear QR"}</text>
                    <text x="182" y="356" fill="#E5E7EB" fontSize="17">Escanéalo para ver productos y promociones.</text>
                  </g>
                    </svg>
                    <textarea autoCorrect="on" spellCheck={true} className={`pos-v2-more__banner-direct-input pos-v2-more__banner-direct-input--title${bannerTitleLines.length > 1 ? " is-multiline" : ""}`} value={bannerTitle} onChange={(event) => setBannerTitle(event.target.value.replace(/\n/g, " "))} maxLength={48} rows={2} placeholder="Escribe un título" aria-label="Título del banner" />
                    <textarea autoCorrect="on" spellCheck={true} className="pos-v2-more__banner-direct-input pos-v2-more__banner-direct-input--subtitle" style={{ top: bannerTitleLines.length > 1 ? "49%" : "38%" }} value={bannerSubtitle} onChange={(event) => setBannerSubtitle(event.target.value.replace(/\n/g, " "))} maxLength={110} rows={2} placeholder="Escribe un subtítulo" aria-label="Subtítulo del banner" />
                    <input autoCorrect="on" spellCheck={true} className="pos-v2-more__banner-direct-input pos-v2-more__banner-direct-input--cta" value={bannerCta} onChange={(event) => setBannerCta(event.target.value)} maxLength={24} placeholder="Llamada a la acción" aria-label="Llamada a la acción del banner" />
                  </div>
                  <footer className="pos-v2-more__banner-modal-footer">
                    <span>Toca los textos de la imagen para cambiarlos.</span>
                    <button type="button" className="pos-v2-more__banner-download" onClick={downloadCatalogBanner}>Descargar imagen promocional</button>
                  </footer>
                </div>
              </div>
            ) : null}
          </div>
          <div className="pos-v2-more__pdf-download">
            <div>
              <h4>Catálogo completo en PDF</h4>
              <p>
                Descarga todos los productos registrados con sus imágenes en un
                documento.
              </p>
            </div>
            <button
              type="button"
              className="pos-v2-more__pdf-button"
              onClick={() => void downloadProductsPdf()}
              disabled={pdfLoading || checkingPlanAccess}
            >
              {checkingPlanAccess
                ? "Revisando tu plan..."
                : pdfLoading
                  ? <LoadingSkeleton variant="inline" label="Preparando PDF..." />
                  : "Descargar PDF"}
            </button>
          </div>
        </section>



        {filteredSections.length === 0 ? (
          <section className="pos-v2-more__empty">
            <p>No encontramos opciones con esa búsqueda.</p>
            <button
              type="button"
              onClick={() => {
                setQuery("");
              }}
            >
              Ver todas las opciones
            </button>
          </section>
        ) : null}

        <section className="pos-v2-more__actions">
          <article>
            <details open><summary className="pos-v2-more__collapse-title"><h3>Tu cuenta</h3><FiChevronDown aria-hidden="true" /></summary>
            <p>
              Cambia de usuario o cierra tu sesión de forma segura.
            </p>
            <button type="button" onClick={() => setShowSignOutConfirm(true)}>
              Cambiar usuario / cerrar sesión
            </button></details>
          </article>
        </section>

        {betaError ? <p className="pos-v2-more__error">{betaError}</p> : null}
        {actionMessage ? (
          <p className="pos-v2-more__info">{actionMessage}</p>
        ) : null}

        {betaResult ? (
          <section
            className="pos-v2-more__result"
            aria-label={`Resultado de ${betaResult.title}`}
          >
            <header>
              <h3>Resultado: {betaResult.title}</h3>
              <button type="button" onClick={() => setBetaResult(null)}>
                Cerrar
              </button>
            </header>
            <pre>{betaResult.payload}</pre>
          </section>
        ) : null}

        <PlanUpgradeModal
          open={Boolean(blockedAction)}
          title={blockedAction?.title}
          message={blockedAction?.message}
          requiredPlan={blockedAction?.requiredPlan}
          ctaLabel={blockedAction?.ctaLabel}
          onClose={closeBlockedActionModal}
          onUpgrade={() => {
            closeBlockedActionModal();

            setUnlockModal({
              title: `Activa ${blockedAction?.requiredPlan ?? "tu plan"}`,
              message:
                "Completa el pago de tu plan para usar esta herramienta.",
              buttonText: "Continuar al pago",
              unlockFeature: "Catalog",
            });
          }}
        />

        <FeatureUnlockModal
          open={Boolean(unlockModal)}
          onClose={() => setUnlockModal(null)}
          title={unlockModal?.title}
          message={unlockModal?.message}
          buttonText={unlockModal?.buttonText}
          unlockFeature={unlockModal?.unlockFeature}
          onPaymentSuccess={() => {
            setUnlockModal(null);
            navigate(POS_V2_PATHS.sales);
          }}
        />

        {showSignOutConfirm ? (
          <section
            className="pos-v2-more__modal"
            role="dialog"
            aria-modal="true"
            aria-label="Confirmar cierre de sesión"
            onClick={() => setShowSignOutConfirm(false)}
          >
            <article onClick={(event) => event.stopPropagation()}>
              <h3>¿Cambiar de usuario?</h3>
              <p>
                Se cerrará la sesión actual para iniciar con otra cuenta o
                negocio.
              </p>
              <div>
                <button
                  type="button"
                  className="is-secondary"
                  onClick={() => setShowSignOutConfirm(false)}
                >
                  Cancelar
                </button>
                <button type="button" onClick={handleSignOut}>
                  Cerrar sesión
                </button>
              </div>
            </article>
          </section>
        ) : null}
      </section>
    </PosV2Shell>
  );
};
