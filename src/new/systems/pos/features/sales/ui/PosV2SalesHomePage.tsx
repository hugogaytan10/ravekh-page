import {formatSplitPayments, parseSplitPayments, splitPaymentLabels, splitPaymentOptions, type SplitAmounts} from "./splitPayments";
import {SkeletonRows, SkeletonText} from '../../../../../core/ui/LayoutSkeleton';

import {authenticatedFetch as fetch} from '../../../../../core/api/sessionFetch';
import { shareSaleTicket, type CompletedSale, type CompletedSaleLine } from "./saleTicket";
import {isVariantAvailableForSale} from "../model/variantAvailability";
import { DEFAULT_TICKET_CUSTOMIZATION, readTicketCustomization, escapeTicketHtml, ticketContactHtml, ticketFooterHtml } from "../../../shared/config/posTicket";
import { persistPosCurrency, readPosCurrency, posMoneyFormatter } from "../../../shared/config/posCurrency";
import { useEffect, useMemo, useRef, useState } from "react";
import { PosV2Shell } from "../../../shared/ui/PosV2Shell";
import {
  FiCreditCard,
  FiDollarSign,
  FiGrid,
  FiRepeat,
  FiShoppingBag,
  FiTrash2,
} from "react-icons/fi";
import { jwtDecode } from "jwt-decode";
import { useNavigate } from "react-router-dom";
import {
  FeatureUnlockModal,
  type UnlockFeature,
} from "../../../shared/ui/FeatureUnlockModal";
import "./PosV2SalesHomePage.css";
import { ModernSystemsFactory } from "../../../../../index";
import { getPosApiBaseUrl } from "../../../shared/config/posEnv";
import { buildPosAuthHeaders,readActivePosBranchId,onPosBranchUpdated } from "../../../shared/config/posBranch";
import {
  POS_SESSION_STORAGE_KEYS,
  readPosSessionSnapshot,
} from "../../../shared/config/posSession";
import {
  getDefaultPosPrinter,
  readPosPrinters,
} from "../../../shared/config/posPrinters";
import {
  hasPosLoyaltyModule,
  normalizePosCouponsPlan,
} from "../../../shared/config/posLoyaltyPlan";
import {
  PosBusinessFeatures,
  PosBusinessFeatureResponse,
  readPosBusinessFeatures,
} from "../../../shared/config/posFeatureFlags";
import { POS_BUSINESS_UPDATED_EVENT } from "../../../shared/config/posSessionRuntime";
import { WEB_COUPONS_DOMAIN } from "../../../../loyalty/features/coupons/config/couponsEnv";
import { clampSaleQuantityToStock } from "../model/saleStock";
import { createIdempotencyKey } from "../../../../../core/api/FetchHttpClient";
import {
  formatRemainingStock,
  getStockLimitMessage,
} from "../model/cartStock";

const ALL_PRODUCTS_SEARCH_DEBOUNCE_MS = 450;
const FREE_PLAN_ORDER_LIMIT_CODE = "FREE_PLAN_ORDER_LIMIT_REACHED";
const FREE_PLAN_SALES_LIMIT = 100;
const POS_UPGRADE_PLAN_PATH = "/upgrade-plan";

type SaleItemVm = {
  id: number;
  name: string;
  price: number;
  originalPrice?: number;
  stock: number | null;
  categoryId: number | null;
  category: string;
  color: string | null;
  image?: string;
  variants: SaleVariantVm[];
};

type SaleVariantVm = {
  id: number | null;
  description: string;
  color: string | null;
  size: string | null;
  price: number;
  stock: number | null;
};

type CartItemVm = {
  cartKey: string;
  productId: number;
  name: string;
  price: number;
  quantity: number;
  stock: number | null;
  variantId: number | null;
  variantLabel: string | null;
  colorId: number | null;
  sizeId: number | null;
  colorLabel: string | null;
  sizeLabel: string | null;
};

type PaymentMethod =
  | "EFECTIVO"
  | "TARJETA DE DEBITO"
  | "TARJETA DE CREDITO"
  | "MONEDERO"
  | "LINK DE PAGO"
  | "OTROS";
type MobileStep = "catalog" | "cart" | "checkout";
type SaleLimitDetails = {
  limit?: number;
  totalOrders?: number;
  totalOrdersThisMonth?: number;
};

type SaleMutationResponse = {
  data?: {orderId?: number; commandId?: number};
  commandId?: number;
  orderId?: number;
  message?: string;
  error?: string;
  code?: string;
  Id?: number;
  details?: SaleLimitDetails;
};

type PlanUpgradePromptState = {
  limit: number;
  totalOrders: number | null;
  message: string;
};

const getIsoDate = (offsetDays = 0): string => {
  const date = new Date();
  if (offsetDays) {
    date.setDate(date.getDate() + offsetDays);
  }
  return date.toISOString().slice(0, 10);
};

const isMobileDevice = (): boolean =>
  /Android|iPhone|iPad|iPod|Windows Phone|webOS/i.test(
    window.navigator.userAgent || "",
  );

const printHtmlDocument = (title: string, html: string): boolean => {
  const previewBlob = new Blob([html], { type: "text/html;charset=utf-8" });
  const previewUrl = URL.createObjectURL(previewBlob);
  const mobile = isMobileDevice();
  const targetWindow = window.open(
    previewUrl,
    "_blank",
    mobile ? undefined : "noopener,noreferrer,width=820,height=960",
  );

  if (targetWindow) {
    targetWindow.focus();
    window.setTimeout(() => URL.revokeObjectURL(previewUrl), 60_000);
    return true;
  }

  if (mobile) {
    window.location.href = previewUrl;
    return true;
  }

  URL.revokeObjectURL(previewUrl);
  return false;
};

type CustomerVm = {
  id: number;
  name: string;
};

type CategoryVm = {
  id: number;
  name: string;
};

type ProductExtraOptionVm = {
  id: number;
  description: string;
};

type ProductExtrasVm = {
  COLOR: ProductExtraOptionVm[];
  TALLA: ProductExtraOptionVm[];
} | null;

type VariantApiResponse = {
  Available?: boolean | number | null;
  Id?: number | null;
  Description?: string | null;
  Color?: string | null;
  Size?: string | null;
  Talla?: string | null;
  Price?: number | null;
  PromotionPrice?: number | null;
  Stock?: number | null;
};
type TableProductApiResponse = {
  Id?: number | null;
  Table_Id?: number | null;
  Product_Id?: number | null;
  Variant_Id?: number | null;
  Quantity?: number | null;
};
type TableProductDetailApiResponse = {
  Id?: number | null;
  Product_Id?: number | null;
  Variant_Id?: number | null;
  Quantity?: number | null;
  ProductName?: string | null;
  Name?: string | null;
  VariantName?: string | null;
  Description?: string | null;
  Price?: number | null;
  VariantPrice?: number | null;
  ProductPrice?: number | null;
  Price1?: number | null;
  ProductId?: number | null;
  Item_Id?: number | null;
  Item_Quantity?: number | null;
  Item_Name?: string | null;
  Item_Description?: string | null;
  Item_Price?: number | null;
  Color_Id?: number | null;
  Size_Id?: number | null;
};
type TableApiResponse = {
  Id?: number | null;
  Name?: string | null;
  IsAvailable?: boolean | number | null;
  Table_Zone_Id?: number | null;
  TableZoneId?: number | null;
  Zone_Id?: number | null;
};

type TableZoneApiResponse = {
  Id?: number | null;
  Name?: string | null;
  Active?: boolean | number | string | null;
  Tables?: TableApiResponse[] | null;
};

const PAYMENT_METHOD_OPTIONS: Array<{
  value: PaymentMethod;
  label: string;
  Icon: typeof FiDollarSign;
}> = [
  { value: "EFECTIVO", label: "Efectivo", Icon: FiDollarSign },
  { value: "TARJETA DE DEBITO", label: "Tarjeta débito", Icon: FiCreditCard },
  { value: "TARJETA DE CREDITO", label: "Tarjeta crédito", Icon: FiCreditCard },
  { value: "MONEDERO", label: "Monedero", Icon: FiRepeat },
  { value: "LINK DE PAGO", label: "Link de pago", Icon: FiRepeat },
  { value: "OTROS", label: "Otros", Icon: FiRepeat },
];

const API_BASE_URL = getPosApiBaseUrl();
const EMPLOYEE_ID_KEY = POS_SESSION_STORAGE_KEYS.employeeId;
const DEFAULT_SALES_LIMIT = "EMPRENDEDOR";
const FREE_SALES_PLAN_VALUES = new Set(["GRATUITO", "PRUEBA", "GRATUITO ONLINE"]);
const DEBUG_KEY = "pos-v2-debug";
type TableZoneVm = {
  id: number;
  name: string;
  isActive: boolean;
};

type TableVm = {
  id: number;
  name: string;
  zoneId: number | null;
};
type SalesTaxVm = {
  enabled: boolean;
  description: string;
  value: number;
  isPercent: boolean;
  canBeRemovedAtSale: boolean;
};

type TokenPayload = {
  Id?: number | string;
  id?: number | string;
  employeeId?: number | string;
  Employee_Id?: number | string;
  sub?: number | string;
};

const toAbsoluteImageUrl = (image?: string | null): string | undefined => {
  if (!image) return undefined;

  const candidate = image.trim();
  if (!candidate) return undefined;

  if (/^https?:\/\//i.test(candidate) || candidate.startsWith("data:")) {
    return candidate;
  }

  const normalizedPath = candidate.startsWith("/")
    ? candidate.slice(1)
    : candidate;

  try {
    return new URL(normalizedPath, API_BASE_URL).toString();
  } catch {
    return undefined;
  }
};

const toCartKey = (
  productId: number,
  variantId: number | null,
  colorId: number | null = null,
  sizeId: number | null = null,
): string =>
  `${productId}:${variantId ?? "base"}:${colorId ?? "none"}:${sizeId ?? "none"}`;

const toVariantLabel = (variant: SaleVariantVm): string => {
  const label = variant.description.trim();
  return label.length > 0 ? label : "Variante";
};

export const PosV2SalesHomePage = () => {
  const saleIdempotencyRef = useRef<{ fingerprint: string; key: string } | null>(null);
  const navigate = useNavigate();
  const [search, setSearch] = useState("");
  const productQuery = search.trim().length >= 2 ? search.trim() : "";
  const [categoryKey, setCategoryKey] = useState("all");
  const [isGrid, setIsGrid] = useState(true);
  const [products, setProducts] = useState<SaleItemVm[]>([]);
  const [catalogRevision, setCatalogRevision] = useState(0);
  const [categories, setCategories] = useState<CategoryVm[]>([]);
  const [availableCategoryIds, setAvailableCategoryIds] = useState<number[]>(
    [],
  );
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [productsError, setProductsError] = useState<string | null>(null);
  const [cart, setCart] = useState<Record<string, CartItemVm>>({});
  const [discountPercent, setDiscountPercent] = useState("0");
  const [fixedDiscount, setFixedDiscount] = useState("0");
  const discountSourceRef = useRef<"percent" | "fixed">("percent");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("EFECTIVO");
  const [useSplitPayments, setUseSplitPayments] = useState(false);
  const [splitAmounts, setSplitAmounts] = useState<SplitAmounts>({});
  const [payLater, setPayLater] = useState(false);
  const [initialPayment, setInitialPayment] = useState("0");
  const [ticket, setTicket] = useState<string | null>(null);
  const [ticketShareMessage, setTicketShareMessage] = useState("");
  const [mobileStep, setMobileStep] = useState<MobileStep>("catalog");
  const [validationError, setValidationError] = useState<string | null>(null);
  const [planUpgradePrompt, setPlanUpgradePrompt] =
    useState<PlanUpgradePromptState | null>(null);
  const [salesPlanUnlockModal, setSalesPlanUnlockModal] = useState<{
    title: string;
    message: string;
    buttonText: string;
    unlockFeature?: UnlockFeature;
  } | null>(null);
  const [isCompletingSale, setIsCompletingSale] = useState(false);
  const [tables, setTables] = useState<TableVm[]>([]);
  const [tableBranchId,setTableBranchId]=useState(()=>readActivePosBranchId());
  const [tableZones, setTableZones] = useState<TableZoneVm[]>([]);
  const [tablesByZone, setTablesByZone] = useState<Record<number, TableVm[]>>(
    {},
  );
  const [selectedTableZoneId, setSelectedTableZoneId] = useState<string>("");
  const [selectedTableId, setSelectedTableId] = useState<string>("");
  useEffect(() => {
    // Recargar productos también recarga el borrador de una mesa abierta.
    if (selectedTableId) return;
    const refresh = () => setCatalogRevision(current => current + 1);
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [selectedTableId]);
  useEffect(()=>onPosBranchUpdated(branch=>{
    if (branch.id === tableBranchId) return;
    setProducts([]);
    setAvailableCategoryIds([]);
    setCategories([]);
    setCategoryKey("all");
    setCurrentPage(1);
    setCart({});
    setMobileStep("catalog");
    setTableBranchId(branch.id);setTableZones([]);setTables([]);setTablesByZone({});
    setSelectedTableZoneId('');setSelectedTableId('');
    productSelectionContextRef.current += 1;
    setVariantSelection(null);setVariantModalError(null);setExtrasCache({});
  }),[tableBranchId]);
  const [completedSale, setCompletedSale] = useState<CompletedSale | null>(
    null,
  );
  const [quoteBusinessName, setQuoteBusinessName] = useState("Mi negocio");
  const [quoteClientName, setQuoteClientName] = useState("");
  const [quoteLogoUrl, setQuoteLogoUrl] = useState("");
  const [cashierName, setCashierName] = useState("");
  const [ticketBusiness, setTicketBusiness] = useState({ phone: "", address: "" });
  const [quoteIssueDate, setQuoteIssueDate] = useState(() => getIsoDate(0));
  const [quoteValidUntil, setQuoteValidUntil] = useState(() => getIsoDate(7));
  const [isMobileTablesOpen, setIsMobileTablesOpen] = useState(false);
  const [loadingTables, setLoadingTables] = useState(false);
  const [tablesError, setTablesError] = useState<string | null>(null);
  const [customers, setCustomers] = useState<CustomerVm[]>([]);
  const [customersError, setCustomersError] = useState<string | null>(null);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>("");
  const [salesTax, setSalesTax] = useState<SalesTaxVm | null>(null);
  const [applyTax, setApplyTax] = useState(false);
  const [taxError, setTaxError] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageInput, setPageInput] = useState("1");
  const [totalPages, setTotalPages] = useState(1);
  const [hasNextPage, setHasNextPage] = useState(false);
  const [hasPrevPage, setHasPrevPage] = useState(false);
  const [planLimit, setPlanLimit] = useState("");
  useEffect(() => {
    const update = (event: Event) => {
      const business = (event as CustomEvent<PosBusinessFeatures>).detail;
      if (business.plan) setPlanLimit(business.plan);
      setCouponsPlan(normalizePosCouponsPlan(business.fidelity ?? 0));
    };
    window.addEventListener(POS_BUSINESS_UPDATED_EVENT, update);
    return () => window.removeEventListener(POS_BUSINESS_UPDATED_EVENT, update);
  }, []);
  const [isPlanLimitReady, setIsPlanLimitReady] = useState(false);
  const isFreeSalesPlan = FREE_SALES_PLAN_VALUES.has(planLimit.trim().toUpperCase());
  const areSalesRelationSelectorsLocked = !isPlanLimitReady;
  const [couponsPlan, setCouponsPlan] = useState<0 | 1 | 2>(0);
  const [variantSelection, setVariantSelection] = useState<{
    product: SaleItemVm;
    variants: SaleVariantVm[];
    extras: ProductExtrasVm;
    selectedVariantKeys: string[];
    selectedSizeId: number | null;
    quantities: Record<string, number>;
  } | null>(null);
  const [extrasCache, setExtrasCache] = useState<
    Record<number, ProductExtrasVm>
  >({});
  const [imageLoadErrors, setImageLoadErrors] = useState<Record<number, true>>(
    {},
  );
  const [uiMessage, setUiMessage] = useState<string>("");
  const [variantModalError, setVariantModalError] = useState<string | null>(
    null,
  );
  const productSelectionContextRef = useRef(0);
  const activeTableDraftRef = useRef("");
  const loadingTableDraftRef = useRef(false);
  const skippingDraftSyncRef = useRef(false);
  const tableDraftSyncRef = useRef<Promise<void>>(Promise.resolve());
  const keepCartForNextTableSelectionRef = useRef(false);

  const debugLog = (...args: unknown[]) => {
    if (window.localStorage.getItem(DEBUG_KEY) === "true") {
      console.log("[POS-V2-SALES]", ...args);
    }
  };

  const toSaleItemVm = (item: {
    id: number;
    name: string;
    price: number;
    promotionPrice?: number | null;
    stock: number | null;
    categoryId: number | null;
    categoryName: string | null;
    color: string | null;
    image: string | null;
    images: string[];
    variants: Array<{
      id: number | null;
      description: string;
      color: string | null;
      size: string | null;
      price: number | null;
      promotionPrice: number | null;
      stock: number | null;
    }>;
  }): SaleItemVm => ({
    id: item.id,
    name: item.name,
    price: item.promotionPrice ?? item.price,
    originalPrice: item.promotionPrice ? item.price : undefined,
    stock: item.stock,
    categoryId: item.categoryId,
    category: item.categoryName?.trim() || "General",
    color: item.color?.trim() || null,
    image: toAbsoluteImageUrl(item.image || item.images?.find(Boolean)),
    variants: item.variants.map((variant) => {
      const variantPrice =
        typeof variant.promotionPrice === "number" && variant.promotionPrice > 0
          ? variant.promotionPrice
          : (variant.price ?? item.price);

      return {
        id: variant.id,
        description: variant.description.trim(),
        color: variant.color,
        size: variant.size,
        price: variantPrice,
        stock: variant.stock,
      };
    }),
  });

  const getCurrentSession = () => readPosSessionSnapshot();
  const handleSelectTable = (nextTableId: string) => {
    if (areSalesRelationSelectorsLocked) {
      setSelectedTableId("");
      return;
    }

    if (isFreeSalesPlan && String(nextTableId ?? "").trim()) {
      openSalesRelationUpgradeModal();
      return;
    }

    const normalized = String(nextTableId ?? "").trim();
    const comingFromNoTable = !selectedTableId;
    const movingToSpecificTable = normalized.length > 0;
    const hasCartItems = Object.keys(cart).length > 0;

    if (comingFromNoTable && movingToSpecificTable && hasCartItems) {
      keepCartForNextTableSelectionRef.current = true;
    } else {
      keepCartForNextTableSelectionRef.current = false;
    }

    setSelectedTableId(normalized);
  };

  const isFreePlanOrderLimitError = (
    responseData: SaleMutationResponse | null,
  ): boolean => {
    const code = String(responseData?.code ?? "").trim();
    const message = String(
      responseData?.message ?? responseData?.error ?? "",
    ).toLowerCase();

    return (
      code === FREE_PLAN_ORDER_LIMIT_CODE ||
      (message.includes("plan gratuito") &&
        (message.includes("50") || message.includes("100")) &&
        message.includes("venta"))
    );
  };

  const openPlanUpgradePrompt = (responseData: SaleMutationResponse | null) => {
    const rawLimit = Number(responseData?.details?.limit);
    const rawTotalOrders = Number(responseData?.details?.totalOrders ?? responseData?.details?.totalOrdersThisMonth);
    const limit =
      Number.isFinite(rawLimit) && rawLimit > 0
        ? rawLimit
        : FREE_PLAN_SALES_LIMIT;
    const totalOrders =
      Number.isFinite(rawTotalOrders) && rawTotalOrders >= 0
        ? rawTotalOrders
        : null;
    const message =
      responseData?.message?.trim() ||
      `Tu plan gratuito permite hasta ${limit} ventas en total. Actualiza tu plan para seguir registrando ventas.`;

    setValidationError(null);
    setPlanUpgradePrompt({
      limit,
      totalOrders,
      message,
    });
    setMobileStep("checkout");
  };
  const handleOpenSalesPlanCheckout = () => {
    setPlanUpgradePrompt(null);

    setSalesPlanUnlockModal({
      title: "Activa START",
      message:
        "Completa el pago para activar tu plan y seguir registrando ventas.",
      buttonText: "Continuar al pago",
      unlockFeature: "Pos",
    });
  };

  const openSalesRelationUpgradeModal = () => {
    setSalesPlanUnlockModal({
      title: "Activa START",
      message:
        "Actualiza tu plan para seleccionar mesas, zonas o clientes en ventas.",
      buttonText: "Continuar al pago",
      unlockFeature: "Pos",
    });
  };
  useEffect(() => {
    const { token, businessId } = getCurrentSession();
    const categoryId = categoryKey === "all" ? null : Number(categoryKey);

    if (!token || !businessId) {
      setProducts([]);
      setLoadingProducts(false);
      setProductsError(
        "No encontramos sesión activa de negocio para cargar productos.",
      );
      return;
    }

    if (!isPlanLimitReady) {
      setLoadingProducts(true);
      return;
    }

    const factory = new ModernSystemsFactory(API_BASE_URL);
    const productService = factory.createPosProductService();

    let active = true;
    setLoadingProducts(true);
    setProducts([]);
    setProductsError(null);
    const timeout = window.setTimeout(() => {
      productService
      .getSellableProductsPaginated(
        businessId,
        token,
        planLimit,
        currentPage,
        Number.isFinite(categoryId) ? categoryId : null,
        productQuery || undefined,
      )
      .then((response) => {
        if (!active) return;
        const mapped: SaleItemVm[] = response.products.map((item) =>
          toSaleItemVm(item),
        );

        setProducts(mapped);
        setCurrentPage(response.pagination.page);
        setTotalPages(response.pagination.totalPages);
        setHasNextPage(
          response.pagination.hasNext ||
            response.pagination.page < response.pagination.totalPages,
        );
        setHasPrevPage(
          response.pagination.hasPrev || response.pagination.page > 1,
        );

        if (categoryId === null && !productQuery) {
          setAvailableCategoryIds(response.pagination.categoryIds);
        }
      })
      .catch((error) => {
        if (!active) return;
        setProducts([]);
        setProductsError(
          error instanceof Error
            ? error.message
            : "No pudimos cargar tus productos.",
        );
      })
      .finally(() => { if (active) setLoadingProducts(false); });
    }, productQuery ? ALL_PRODUCTS_SEARCH_DEBOUNCE_MS : 0);
    return () => {
      active = false;
      window.clearTimeout(timeout);
    };
  }, [tableBranchId, catalogRevision, categoryKey, currentPage, isPlanLimitReady, planLimit, productQuery]);


  useEffect(() => {
    if (!isFreeSalesPlan) return;
    setSelectedTableId("");
    setSelectedCustomerId("");
  }, [isFreeSalesPlan]);

  useEffect(() => {
    const { token, businessId } = getCurrentSession();

    if (!token || !businessId) {
      return;
    }

    const employeeId = readPosSessionSnapshot().employeeId;
    if (employeeId) {
      fetch(new URL(`employee/${employeeId}`, API_BASE_URL).toString(), { headers: buildPosAuthHeaders(token) })
        .then(response => response.ok ? response.json() : null).then(user => { if (user?.Name) setCashierName(String(user.Name)); }).catch(() => undefined);
    }
    const factory = new ModernSystemsFactory(API_BASE_URL);
    const businessService = factory.createPosBusinessSettingsService();

    businessService
      .getSettings(businessId, token)
      .then((settings) => {
        const normalizedPlan = (settings.plan ?? "").trim();
        const storedPlan = (window.localStorage.getItem("plan") ?? "").trim();
        const resolvedPlan =
          normalizedPlan || storedPlan || DEFAULT_SALES_LIMIT;

        setPlanLimit(resolvedPlan);
        window.localStorage.setItem("plan", resolvedPlan);
      })
      .catch(() => {
        const fallbackPlan =
          (window.localStorage.getItem("plan") ?? "").trim() ||
          DEFAULT_SALES_LIMIT;
        setPlanLimit(fallbackPlan);
      })
      .finally(() => setIsPlanLimitReady(true));
  }, []);

  useEffect(() => {
    const { token, businessId } = getCurrentSession();
    if (!token || !businessId) return;

    fetch(new URL(`business/${businessId}`, API_BASE_URL).toString(), {
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
    })
      .then((response) => (response.ok ? response.json() : null))
      .then(
        (
          payload:
            | ({
                Name?: string;
                name?: string;
                Logo?: string;
                logo?: string;
                PhoneNumber?: string;
                Address?: string;
                MoneyTipe?: string;
              } & PosBusinessFeatureResponse)
            | null,
        ) => {
          if (!payload) return;
          const businessName = String(
            payload.Name ?? payload.name ?? "",
          ).trim();
          const logoUrl = String(payload.Logo ?? payload.logo ?? "").trim();
          setTicketBusiness({ phone: payload.PhoneNumber || "", address: payload.Address || "" });
          persistPosCurrency(businessId, payload.MoneyTipe);
          if (businessName) setQuoteBusinessName(businessName);
          if (logoUrl) setQuoteLogoUrl(logoUrl);
          setCouponsPlan(
            normalizePosCouponsPlan(
              readPosBusinessFeatures(payload).fidelity ?? 0,
            ),
          );
        },
      )
      .catch(() => {
        setCouponsPlan(0);
      });
  }, []);

  useEffect(() => {
    const { token, businessId } = getCurrentSession();

    if (!token || !businessId) {
      setSalesTax(null);
      setApplyTax(false);
      return;
    }

    const factory = new ModernSystemsFactory(API_BASE_URL);
    const salesTaxPage = factory.createPosSalesTaxPage();

    salesTaxPage
      .getSalesTaxSettings(businessId, token)
      .then((settings) => {
        if (!settings.enabled) {
          setSalesTax(null);
          setApplyTax(false);
          setTaxError(null);
          return;
        }

        setSalesTax({
          enabled: settings.enabled,
          description: settings.description?.trim() || "Impuesto",
          value: settings.value,
          isPercent: settings.isPercent,
          canBeRemovedAtSale: settings.canBeRemovedAtSale,
        });
        setApplyTax(true);
        setTaxError(null);
      })
      .catch((cause) => {
        setSalesTax(null);
        setApplyTax(false);
        setTaxError(
          cause instanceof Error
            ? cause.message
            : "No fue posible cargar impuesto de venta.",
        );
      });
  }, []);

  useEffect(() => {
    const { token, businessId } = getCurrentSession();

    if (!token || !businessId) {
      setCustomers([]);
      return;
    }

    const factory = new ModernSystemsFactory(API_BASE_URL);
    const customerService = factory.createPosCustomerService();

    customerService
      .listCustomers(businessId, token)
      .then((items) => {
        const mapped = items.map((customer) => ({
          id: customer.id,
          name: customer.name.trim() || `Cliente #${customer.id}`,
        }));
        setCustomers(mapped);
        setCustomersError(null);
      })
      .catch((cause) => {
        setCustomers([]);
        setCustomersError(
          cause instanceof Error
            ? cause.message
            : "No fue posible cargar clientes.",
        );
      });
  }, []);

  useEffect(() => {
    if (!selectedCustomerId) return;
    const selectedCustomer = customers.find(
      (customer) => String(customer.id) === selectedCustomerId,
    );
    if (selectedCustomer?.name) {
      setQuoteClientName(selectedCustomer.name);
    }
  }, [selectedCustomerId, customers]);

  useEffect(() => {
    const { token, businessId } = getCurrentSession();

    if (!token || !businessId) {
      setTables([]);
      setTableZones([]);
      setTablesError("No encontramos sesión para cargar zonas y mesas.");
      return;
    }

    const headers = buildPosAuthHeaders(token);

    setLoadingTables(true);

    fetch(
      new URL("restaurant/branch/zones", API_BASE_URL).toString(),
      { headers },
    )
      .then(async (zonesResponse) => {
        if (!zonesResponse.ok) {
          throw new Error(
            `No se pudieron cargar zonas (${zonesResponse.status}).`,
          );
        }

        const zonesPayload = (await zonesResponse.json().catch(() => null)) as
          | TableZoneApiResponse[]
          | { data?: TableZoneApiResponse[] }
          | null;
        const rawZones = Array.isArray(zonesPayload) ? zonesPayload : zonesPayload?.data ?? [];
        const normalizedZones = rawZones
          .map((zone) => ({
            id: Number(zone.Id ?? 0),
            name: String(zone.Name ?? "").trim(),
            isActive:
              zone.Active === true ||
              zone.Active === 1 ||
              zone.Active === "1" ||
              zone.Active === "true",
          }))
          .filter((zone) => zone.id > 0 && zone.name.length > 0)
          .sort((a, b) => a.id - b.id);

        const preloadedTables: Record<number, TableVm[]> = {};
        rawZones.forEach((zone) => {
          const zoneId = Number(zone.Id ?? 0);
          const rows = Array.isArray(zone.Tables) ? zone.Tables : [];
          if (zoneId <= 0) return;

          preloadedTables[zoneId] = rows
            .map((table) => ({
              id: Number(table.Id ?? 0),
              name: String(table.Name ?? "").trim(),
              isAvailable:
                table.IsAvailable === true || table.IsAvailable === 1,
              zoneId:
                Number(
                  table.Table_Zone_Id ??
                    table.TableZoneId ??
                    table.Zone_Id ??
                    zoneId,
                ) || zoneId,
            }))
            .filter((table) => table.id > 0 && table.name.length > 0)
            .map(({ id, name, zoneId }) => ({ id, name, zoneId }))
            .sort((a, b) => a.id - b.id);
        });

        return { normalizedZones, preloadedTables };
      })
      .then(({ normalizedZones, preloadedTables }) => {
        if(readActivePosBranchId()!==tableBranchId)return;
        debugLog(
          "Zonas cargadas desde endpoint /restaurant/branch/zones",
          normalizedZones,
        );
        setTableZones(normalizedZones);
        setTablesByZone(preloadedTables);
        setTablesError(null);
      })
      .catch((error) => {
        if(readActivePosBranchId()!==tableBranchId)return;
        console.error("[POS-V2-SALES] Error al cargar zonas", error);
        setTables([]);
        setTableZones([]);
        setTablesByZone({});
        setTablesError(
          error instanceof Error
            ? error.message
            : "No se pudieron cargar zonas.",
        );
      })
      .finally(() => setLoadingTables(false));
  }, [tableBranchId]);

  useEffect(() => {
    if (isFreeSalesPlan || tableZones.length === 0) {
      setSelectedTableZoneId("");
      setSelectedTableId("");
      return;
    }

    if (!tableZones.some((zone) => String(zone.id) === selectedTableZoneId)) {
      setSelectedTableZoneId(String(tableZones[0]?.id ?? ""));
      setSelectedTableId("");
    }
  }, [isFreeSalesPlan, tableZones, selectedTableZoneId]);

  useEffect(() => {
    const { token } = getCurrentSession();
    if (isFreeSalesPlan || !token || !selectedTableZoneId) {
      setTables([]);
      return;
    }

    const currentZoneId = Number(selectedTableZoneId);
    if (
      Number.isFinite(currentZoneId) &&
      currentZoneId > 0 &&
      tablesByZone[currentZoneId]
    ) {
      setTables(tablesByZone[currentZoneId] ?? []);
      return;
    }

    const headers = buildPosAuthHeaders(token);

    setLoadingTables(true);
    fetch(
      new URL(`tables/zone/${selectedTableZoneId}`, API_BASE_URL).toString(),
      { headers },
    )
      .then(async (response) => {
        if (!response.ok) {
          throw new Error(`No se pudieron cargar mesas (${response.status}).`);
        }

        const tablesPayload = (await response.json().catch(() => null)) as
          | TableApiResponse[]
          | null;
        return (Array.isArray(tablesPayload) ? tablesPayload : [])
          .map((table) => ({
            id: Number(table.Id ?? 0),
            name: String(table.Name ?? "").trim(),
            isAvailable: table.IsAvailable === true || table.IsAvailable === 1,
            zoneId:
              Number(
                table.Table_Zone_Id ?? table.TableZoneId ?? table.Zone_Id ?? 0,
              ) || null,
          }))
          .filter(
            (table) =>
              table.id > 0 && table.name.length > 0 && table.isAvailable,
          )
          .map(({ id, name, zoneId }) => ({ id, name, zoneId }))
          .sort((a, b) => a.id - b.id);
      })
      .then((zoneTables) => {
        debugLog(
          `Mesas cargadas desde endpoint /tables/zone/${selectedTableZoneId}`,
          zoneTables,
        );
        setTables(zoneTables);
        setTablesByZone((current) => ({
          ...current,
          [Number(selectedTableZoneId)]: zoneTables,
        }));
        setTablesError(null);
      })
      .catch((error) => {
        console.error("[POS-V2-SALES] Error al cargar mesas por zona", error);
        setTables([]);
        setTablesError(
          error instanceof Error
            ? error.message
            : "No se pudieron cargar mesas.",
        );
      })
      .finally(() => setLoadingTables(false));
  }, [isFreeSalesPlan, selectedTableZoneId, tablesByZone]);

  const visibleTables = useMemo(() => {
    if (!isFreeSalesPlan || tables.length > 0) return tables;

    const uniqueTables = new Map<number, TableVm>();
    Object.values(tablesByZone)
      .flat()
      .forEach((table) => uniqueTables.set(table.id, table));
    return Array.from(uniqueTables.values());
  }, [isFreeSalesPlan, tables, tablesByZone]);

  useEffect(() => {
    if (visibleTables.length === 0) {
      setSelectedTableId("");
      return;
    }

    if (!visibleTables.some((table) => String(table.id) === selectedTableId)) {
      setSelectedTableId("");
    }
  }, [visibleTables, selectedTableId]);

  useEffect(() => {
    const { token, businessId } = getCurrentSession();

    if (!token || !businessId) {
      setCategories([]);
      return;
    }

    const factory = new ModernSystemsFactory(API_BASE_URL);
    const productService = factory.createPosProductService();

    let active = true;
    productService
      .getBusinessCategories(businessId, token)
      .then((rows) => {
        if (active) setCategories(rows.map((row) => ({ id: row.id, name: row.name })));
      })
      .catch(() => { if (active) setCategories([]); });
    return () => { active = false; };
  }, [tableBranchId]);

  const categoryOptions = useMemo(() => {
    const dynamic = categories.filter(
      (item) =>
        availableCategoryIds.length === 0 ||
        availableCategoryIds.includes(item.id),
    );
    return [
      { key: "all", label: "Todas" },
      ...dynamic.map((item) => ({ key: String(item.id), label: item.name })),
    ];
  }, [availableCategoryIds, categories]);

  useEffect(() => {
    if (!categoryOptions.some((item) => item.key === categoryKey)) {
      setCategoryKey("all");
    }
  }, [categoryOptions, categoryKey]);

  const filteredProducts = useMemo(() => {
    if (productQuery) return products;
    const normalized = search.trim().toLowerCase();
    return products.filter((product) =>
      product.name.toLowerCase().includes(normalized),
    );
  }, [products, search, productQuery]);

  useEffect(() => {
    setCurrentPage(1);
  }, [categoryKey]);

  useEffect(() => {
    setPageInput(String(currentPage));
  }, [currentPage]);

  useEffect(() => {
    if (!uiMessage) return;
    const timeout = window.setTimeout(() => setUiMessage(""), 2200);
    return () => window.clearTimeout(timeout);
  }, [uiMessage]);

  useEffect(() => {
    if (!variantSelection) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setVariantSelection(null);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [variantSelection]);

  const cartItems = useMemo(() => Object.values(cart), [cart]);
  const hasTableSelection = tableZones.length > 0 && visibleTables.length > 0;
  const hasCustomers = customers.length > 0;
  const selectedTableName = useMemo(
    () =>
      visibleTables.find((table) => String(table.id) === selectedTableId)
        ?.name ?? "Sin mesa",
    [visibleTables, selectedTableId],
  );

  const resolveCartItemFromTableDraft = (
    row: TableProductDetailApiResponse,
    productCatalog?: SaleItemVm,
  ): CartItemVm | null => {
    const directProductId = Number(row.Product_Id ?? row.ProductId ?? 0);
    const fallbackId = Number(row.Item_Id ?? row.Id ?? 0);
    const productId =
      Number.isFinite(directProductId) && directProductId > 0
        ? directProductId
        : Number.isFinite(fallbackId) && fallbackId > 0
          ? fallbackId
          : 0;
    if (!Number.isFinite(productId) || productId <= 0) return null;

    const variantIdCandidate = Number(row.Variant_Id);
    const variantId =
      Number.isFinite(variantIdCandidate) && variantIdCandidate > 0
        ? variantIdCandidate
        : null;
    const quantityCandidate = Number(row.Item_Quantity ?? row.Quantity ?? 1);
    const quantity =
      Number.isFinite(quantityCandidate) && quantityCandidate > 0
        ? Math.floor(quantityCandidate)
        : 1;

    const variantFromCatalog =
      variantId !== null
        ? (productCatalog?.variants.find((item) => item.id === variantId) ??
          null)
        : null;

    const fallbackName = String(row.Item_Name ?? row.ProductName ?? row.Name ?? "").trim();
    const fallbackVariantLabel = String(
      row.VariantName ?? row.Item_Description ?? row.Description ?? "",
    ).trim();
    const rawPrice = Number(
      row.VariantPrice ??
        row.Item_Price ??
        row.Price ??
        row.Price1 ??
        row.ProductPrice ??
        productCatalog?.price ??
        0,
    );
    const safePrice = Number.isFinite(rawPrice) && rawPrice >= 0 ? rawPrice : 0;
    const variantLabel = variantFromCatalog
      ? toVariantLabel(variantFromCatalog)
      : fallbackVariantLabel.length > 0
        ? fallbackVariantLabel
        : null;

    const cartKey = toCartKey(productId, variantId);
    return {
      cartKey,
      productId,
      name: productCatalog?.name ?? (fallbackName || `Producto #${productId}`),
      price: variantFromCatalog?.price ?? safePrice,
      quantity,
      stock: variantFromCatalog
        ? variantFromCatalog.stock
        : (productCatalog?.stock ?? null),
      variantId,
      variantLabel,
      colorId: row.Color_Id ? Number(row.Color_Id) : null,
      sizeId: row.Size_Id ? Number(row.Size_Id) : null,
      colorLabel: variantFromCatalog?.color ?? null,
      sizeLabel: variantFromCatalog?.size ?? null,
    };
  };

  useEffect(() => {
    const { token } = getCurrentSession();
    const previousTableId = activeTableDraftRef.current;
    activeTableDraftRef.current = selectedTableId;
    if (previousTableId && previousTableId !== selectedTableId) {
      setCart({});
      setSelectedCustomerId("");
      setDiscountPercent("0");
      setFixedDiscount("0");
      discountSourceRef.current = "percent";
    }
    if (!token || !selectedTableId) {
      loadingTableDraftRef.current = false;
      skippingDraftSyncRef.current = false;
      return;
    }

    const tableId = Number(selectedTableId);
    if (!Number.isFinite(tableId) || tableId <= 0) return;

    if (keepCartForNextTableSelectionRef.current) {
      keepCartForNextTableSelectionRef.current = false;
      return;
    }

    let cancelled = false;
    let releaseTimer: number | undefined;
    const headers = buildPosAuthHeaders(token);

    loadingTableDraftRef.current = true;
    skippingDraftSyncRef.current = true;

    tableDraftSyncRef.current.then(() => fetch(
      new URL(`restaurant/branch/tables/${tableId}/items`, API_BASE_URL).toString(),
      { headers },
    ))
      .then(async (response) => {
        if (!response.ok) {
          throw new Error(
            `No se pudo cargar borrador de mesa (${response.status}).`,
          );
        }

        const payload = (await response.json().catch(() => [])) as
          | TableProductDetailApiResponse[]
          | { data?: TableProductDetailApiResponse[] }
          | null;
        if (cancelled) return;
        const rows = Array.isArray(payload) ? payload : payload?.data ?? [];

        const nextCart = rows.reduce<Record<string, CartItemVm>>(
          (accumulator, row) => {
            const productId = Number(
              row.Product_Id ?? row.ProductId ?? row.Id ?? 0,
            );
            const productCatalog = products.find(
              (item) => item.id === productId,
            );
            const parsed = resolveCartItemFromTableDraft(row, productCatalog);
            if (!parsed) return accumulator;
            accumulator[parsed.cartKey] = parsed;
            return accumulator;
          },
          {},
        );

        setCart(nextCart);
      })
      .catch((error) => {
        if (cancelled) return;
        console.error("[POS-V2-SALES] Error al cargar borrador de mesa", error);
        setValidationError(
          error instanceof Error
            ? error.message
            : "No se pudo recuperar el borrador de la mesa.",
        );
      })
      .finally(() => {
        if (cancelled) return;
        loadingTableDraftRef.current = false;
        releaseTimer = window.setTimeout(() => {
          skippingDraftSyncRef.current = false;
        }, 0);
      });

    return () => {
      cancelled = true;
      if (releaseTimer !== undefined) window.clearTimeout(releaseTimer);
    };
  }, [products, selectedTableId]);

  useEffect(() => {
    const { token } = getCurrentSession();
    if (
      !token ||
      !selectedTableId ||
      loadingTableDraftRef.current ||
      skippingDraftSyncRef.current
    ) {
      return;
    }

    const tableId = Number(selectedTableId);
    if (!Number.isFinite(tableId) || tableId <= 0) return;

    const headers = buildPosAuthHeaders(token);

    const syncDraft = async () => {
      const items = Object.values(cart).map((item) => ({
        ...(item.variantId ? { Variant_Id: item.variantId } : { Product_Id: item.productId }),
        Quantity: item.quantity,
        Color_Id: item.colorId ?? undefined,
        Size_Id: item.sizeId ?? undefined,
      }));

      const response = await fetch(
        new URL(`restaurant/branch/tables/${tableId}/items`, API_BASE_URL).toString(),
        {
          method: items.length === 0 ? "DELETE" : "PUT",
          headers,
          body: items.length === 0 ? undefined : JSON.stringify({ items }),
        },
      );

      if (!response.ok) {
        throw new Error(`No se pudo guardar borrador en mesa (${response.status}).`);
      }
    };

    // Conserva el orden: un PUT atrasado no debe recrear productos tras Vaciar.
    tableDraftSyncRef.current = tableDraftSyncRef.current.catch(() => undefined).then(syncDraft);
    void tableDraftSyncRef.current.catch((error) => {
      setValidationError("No se pudieron guardar los cambios de la mesa. Revisa tu conexión e inténtalo de nuevo.");
      console.error(
        "[POS-V2-SALES] Error al sincronizar borrador de mesa",
        error,
      );
    });
  }, [cart, selectedTableId]);

  const totals = useMemo(() => {
    const subtotal = cartItems.reduce(
      (acc, item) => acc + item.price * item.quantity,
      0,
    );
    const discount = discountSourceRef.current === "fixed"
      ? Number(fixedDiscount)
      : subtotal * (Number(discountPercent) / 100);
    const taxableBase = Math.max(0, subtotal - discount);
    const taxAmount =
      salesTax && applyTax
        ? salesTax.isPercent
          ? taxableBase * (salesTax.value / 100)
          : salesTax.value
        : 0;
    const total = Math.max(0, taxableBase + taxAmount);
    const items = cartItems.reduce((acc, item) => acc + item.quantity, 0);

    return { subtotal, discount, taxableBase, taxAmount, total, items };
  }, [applyTax, cartItems, discountPercent, fixedDiscount, salesTax]);
  const splitPreview = useSplitPayments ? parseSplitPayments(splitAmounts) : null;
  const splitRemaining = Math.round(totals.total * 100) - (splitPreview?.cents ?? 0);

  const formatDiscountInput = (value: number): string =>
    String(Number(value.toFixed(2)));

  useEffect(() => {
    if (discountSourceRef.current === "fixed") {
      const percentage = totals.subtotal > 0
        ? (Number(fixedDiscount) / totals.subtotal) * 100
        : 0;
      setDiscountPercent(formatDiscountInput(percentage));
      return;
    }

    setFixedDiscount(
      formatDiscountInput(totals.subtotal * (Number(discountPercent) / 100)),
    );
  }, [discountPercent, fixedDiscount, totals.subtotal]);

  const mobileSteps = useMemo(
    () => [
      {
        key: "catalog" as const,
        label: "Catálogo",
        Icon: ({ active }: { active: boolean }) => (
          <FiGrid size={16} color={active ? "#ffffff" : "#6D01D1"} />
        ),
      },
      {
        key: "cart" as const,
        label: "Cantidad",
        helper: totals.items ? `${totals.items} prod.` : undefined,
        Icon: ({ active }: { active: boolean }) => (
          <FiShoppingBag size={16} color={active ? "#ffffff" : "#6D01D1"} />
        ),
      },
      {
        key: "checkout" as const,
        label: "Cobro",
        Icon: ({ active }: { active: boolean }) => (
          <FiDollarSign size={16} color={active ? "#ffffff" : "#6D01D1"} />
        ),
      },
    ],
    [totals.items],
  );

  const loadProductExtras = async (
    productId: number,
  ): Promise<ProductExtrasVm> => {
    if (Object.prototype.hasOwnProperty.call(extrasCache, productId)) {
      return extrasCache[productId];
    }

    const { token } = getCurrentSession();
    if (!token) {
      throw new Error("Inicia sesión nuevamente para consultar las opciones del producto.");
    }

    try {
      const response = await fetch(
        new URL(`extras/product/${productId}`, API_BASE_URL).toString(),
        {
          headers: buildPosAuthHeaders(token),
        },
      );

      if (!response.ok) {
        throw new Error("No se pudieron cargar extras.");
      }

      const data = (await response.json()) as {
        COLOR?: unknown;
        TALLA?: unknown;
      } | null;
      const normalized: ProductExtrasVm = {
        COLOR: Array.isArray(data?.COLOR)
          ? data.COLOR.map((item) => ({
              id: Number((item as { Id?: number }).Id),
              description: String(
                (item as { Description?: string }).Description ?? "",
              ).trim(),
            })).filter(
              (item) =>
                Number.isFinite(item.id) &&
                item.id > 0 &&
                item.description.length > 0,
            )
          : [],
        TALLA: Array.isArray(data?.TALLA)
          ? data.TALLA.map((item) => ({
              id: Number((item as { Id?: number }).Id),
              description: String(
                (item as { Description?: string }).Description ?? "",
              ).trim(),
            })).filter(
              (item) =>
                Number.isFinite(item.id) &&
                item.id > 0 &&
                item.description.length > 0,
            )
          : [],
      };

      const sanitized =
        normalized.COLOR.length || normalized.TALLA.length ? normalized : null;
      setExtrasCache((current) => ({ ...current, [productId]: sanitized }));
      return sanitized;
    } catch {
      throw new Error("No se pudieron cargar las tallas del producto. Inténtalo nuevamente.");
    }
  };

  const loadProductVariants = async (
    product: SaleItemVm,
  ): Promise<SaleVariantVm[]> => {
    const { token } = getCurrentSession();
    if (!token) {
      throw new Error("Inicia sesión nuevamente para consultar las opciones del producto.");
    }

    try {
      const response = await fetch(
        new URL(`variants/product/${product.id}/branch`, API_BASE_URL).toString(),
        {
          headers: buildPosAuthHeaders(token),
        },
      );

      if (!response.ok) {
        throw new Error("No se pudieron cargar variantes.");
      }

      const payload = (await response.json()) as
        | VariantApiResponse[]
        | { data?: VariantApiResponse[] }
        | null;
      const variantRows = Array.isArray(payload) ? payload : payload?.data ?? [];
      const normalized = variantRows
        .filter(isVariantAvailableForSale)
        .map((variant) => ({
            id:
              Number.isSafeInteger(Number(variant.Id)) && Number(variant.Id) > 0
                ? Number(variant.Id)
                : null,
            description: (variant.Description ?? "").trim() || "Variante",
            color: variant.Color?.trim() || null,
            size: variant.Size?.trim() || variant.Talla?.trim() || null,
            price:
              typeof variant.PromotionPrice === "number" &&
              variant.PromotionPrice > 0
                ? variant.PromotionPrice
                : typeof variant.Price === "number" &&
                    Number.isFinite(variant.Price)
                  ? variant.Price
                  : product.price,
            stock:
              typeof variant.Stock === "number" &&
              Number.isFinite(variant.Stock)
                ? variant.Stock
                : null,
          }));

      return normalized;
    } catch {
      throw new Error("No se pudieron cargar las variantes del producto. Inténtalo nuevamente.");
    }
  };

  const addToCartEntry = (
    product: SaleItemVm,
    variant: SaleVariantVm | null,
    quantity = 1,
    colorOption?: ProductExtraOptionVm | null,
    sizeOption?: ProductExtraOptionVm | null,
  ): boolean => {
    const cartKey = toCartKey(
      product.id,
      variant?.id ?? null,
      colorOption?.id ?? null,
      sizeOption?.id ?? null,
    );
    const basePrice = variant?.price ?? product.price;
    const variantLabel = variant ? toVariantLabel(variant) : null;
    const resolvedColorLabel =
      colorOption?.description ?? variant?.color ?? product.color ?? null;
    const normalizedQuantity = Math.max(1, Math.floor(quantity));
    const itemName = product.name;
    const stock = variant ? variant.stock : product.stock;
    const currentQuantity = Object.values(cart)
      .filter(
        (item) =>
          item.productId === product.id &&
          item.variantId === (variant?.id ?? null),
      )
      .reduce((total, item) => total + item.quantity, 0);
    const stockError = getStockLimitMessage(
      stock,
      currentQuantity + normalizedQuantity,
    );
    if (stockError) {
      const message = `${stockError} de ${itemName}`;
      setValidationError(message);
      setVariantModalError(message);
      return false;
    }

    setCart((current) => {
      const existing = current[cartKey];
      const nextQuantity = clampSaleQuantityToStock(
        (existing?.quantity ?? 0) + normalizedQuantity,
        stock,
      );
      if (nextQuantity <= (existing?.quantity ?? 0)) return current;

      return {
        ...current,
        [cartKey]: {
          cartKey,
          productId: product.id,
          name: itemName,
          price: basePrice,
          quantity: nextQuantity,
          stock,
          variantId: variant?.id ?? null,
          variantLabel,
          colorId: colorOption?.id ?? null,
          sizeId: sizeOption?.id ?? null,
          colorLabel: resolvedColorLabel,
          sizeLabel: sizeOption?.description ?? null,
        },
      };
    });
    setUiMessage(`${itemName} agregado al carrito.`);
    setValidationError(null);
    setVariantModalError(null);
    return true;
  };

  const addToCart = async (product: SaleItemVm) => {
    const selectionContext = productSelectionContextRef.current;
    try {
      const variants = await loadProductVariants(product);
      const extras = await loadProductExtras(product.id);
      if (selectionContext !== productSelectionContextRef.current) return;
      const hasExtraSize = (extras?.TALLA.length ?? 0) > 0;
      const hasBaseStock = product.stock === null || product.stock > 0;
      const hasVariants = variants.length > 0;

      if (!hasVariants && !hasExtraSize) {
        if (!hasBaseStock) {
          setValidationError("Este producto no tiene stock disponible.");
          return;
        }
        addToCartEntry(product, null);
        return;
      }

      const availableVariants = variants.filter(
        (variant) =>
          (variant.stock === null || variant.stock > 0) && variant.id !== null,
      );
      if (!availableVariants.length && !hasBaseStock) {
        setValidationError(
          "Este producto no tiene stock disponible ni en base ni en variantes.",
        );
        return;
      }

      const modalVariants = hasBaseStock
        ? [
            {
              id: null,
              description: product.name,
              color: product.color ?? null,
              size: null,
              price: product.price,
              stock: product.stock,
            },
            ...availableVariants,
          ]
        : availableVariants;

      if (modalVariants.length === 1 && !hasExtraSize) {
        addToCartEntry(
          product,
          modalVariants[0].id === null ? null : modalVariants[0],
        );
        return;
      }

      setVariantSelection({
        product,
        variants: modalVariants,
        extras,
        selectedVariantKeys: [],
        selectedSizeId: null,
        quantities: modalVariants.reduce<Record<string, number>>(
          (accumulator, variant) => {
            accumulator[toCartKey(product.id, variant.id)] = 1;
            return accumulator;
          },
          {},
        ),
      });
      setVariantModalError(null);
    } catch (error) {
      if (selectionContext !== productSelectionContextRef.current) return;
      setValidationError(error instanceof Error ? error.message : "No se pudieron consultar las opciones del producto. Inténtalo nuevamente.");
    }
  };

  const setQuantity = (cartKey: string, quantity: number) => {
    const safeQuantity = Number.isNaN(quantity)
      ? 0
      : Math.max(0, Math.floor(quantity));

    const target = cart[cartKey];
    if (!target) return;
    const quantityInOtherRows = Object.values(cart)
      .filter(item => item.cartKey !== cartKey && item.productId === target.productId && item.variantId === target.variantId)
      .reduce((total, item) => total + item.quantity, 0);
    const remainingStock = target.stock === null ? null : Math.max(0, target.stock - quantityInOtherRows);
    const allowedQuantity = clampSaleQuantityToStock(safeQuantity, remainingStock);
    if (allowedQuantity < safeQuantity) {
      setValidationError(
        `${target.name} sólo tiene ${target.stock ?? 0} unidades disponibles.`,
      );
    } else {
      setValidationError(null);
    }

    setCart((current) => {
      const currentTarget = current[cartKey];
      if (!currentTarget) return current;
      if (allowedQuantity <= 0) {
        const { [cartKey]: _, ...rest } = current;
        return rest;
      }

      return {
        ...current,
        [cartKey]: {
          ...currentTarget,
          quantity: allowedQuantity,
        },
      };
    });
  };

  const updateQuantity = (cartKey: string, delta: number) => {
    const target = cart[cartKey];
    if (!target) return;
    setQuantity(cartKey, target.quantity + delta);
  };

  const toggleVariantSelection = (key: string) => {
    setVariantSelection(current => current ? {
      ...current,
      selectedVariantKeys: current.selectedVariantKeys.includes(key)
        ? current.selectedVariantKeys.filter(selected => selected !== key)
        : [...current.selectedVariantKeys, key],
    } : null);
    setVariantModalError(null);
  };

  const confirmVariantSelection = () => {
    if (!variantSelection) return;
    const selectedVariants = variantSelection.variants.filter(item =>
      variantSelection.selectedVariantKeys.includes(toCartKey(variantSelection.product.id, item.id)),
    );
    if (variantSelection.variants.length > 0 && selectedVariants.length === 0) {
      setVariantModalError("Selecciona al menos un producto o variante.");
      return;
    }

    const selectedSize =
      variantSelection.extras?.TALLA.find(
        (option) => option.id === variantSelection.selectedSizeId,
      ) ?? null;

    const needsSize = (variantSelection.extras?.TALLA.length ?? 0) > 0;
    if (needsSize && !selectedSize) {
      setVariantModalError(
        "Debes seleccionar los campos obligatorios antes de agregar.",
      );
      return;
    }

    const entries = selectedVariants.length > 0 ? selectedVariants : [null];
    for (const variant of entries) {
      const selectionKey = toCartKey(variantSelection.product.id, variant?.id ?? null);
      const quantity = Math.max(1, Math.floor(variantSelection.quantities[selectionKey] ?? 1));
      const requested = Object.values(cart)
        .filter(item => item.productId === variantSelection.product.id && item.variantId === (variant?.id ?? null))
        .reduce((total, item) => total + item.quantity, quantity);
      const stock = variant ? variant.stock : variantSelection.product.stock;
      if (clampSaleQuantityToStock(requested, stock) < requested) {
        setVariantModalError(
          (variant?.description || variantSelection.product.name) + " sólo tiene " + (stock ?? 0) + " unidades disponibles.",
        );
        return;
      }
    }
    entries.forEach(variant => {
      const quantity = Math.max(1, Math.floor(variantSelection.quantities[toCartKey(variantSelection.product.id, variant?.id ?? null)] ?? 1));
      addToCartEntry(variantSelection.product, variant?.id === null ? null : variant, quantity, null, selectedSize);
    });
    setVariantSelection(null);
    setValidationError(null);
    setVariantModalError(null);
  };

  const discountValue = Number(discountPercent);
  const scrollToProductsTop = () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const goToPage = () => {
    const target = Number(pageInput);
    if (!Number.isFinite(target)) return;
    const normalized = Math.min(Math.max(1, Math.floor(target)), totalPages);
    if (normalized === currentPage) return;
    setCurrentPage(normalized);
    scrollToProductsTop();
  };

  const resolveEmployeeId = (token: string): number => {
    const fromStorage = Number(window.localStorage.getItem(EMPLOYEE_ID_KEY));
    if (Number.isFinite(fromStorage) && fromStorage > 0) {
      return fromStorage;
    }

    try {
      const decoded = jwtDecode<TokenPayload>(token);
      const decodedCandidate =
        decoded.employeeId ??
        decoded.Employee_Id ??
        decoded.Id ??
        decoded.id ??
        decoded.sub;
      const parsedDecoded = Number(decodedCandidate);
      if (Number.isFinite(parsedDecoded) && parsedDecoded > 0) {
        window.localStorage.setItem(EMPLOYEE_ID_KEY, String(parsedDecoded));
        debugLog("Employee_Id recuperado desde JWT.", parsedDecoded);
        return parsedDecoded;
      }
    } catch (error) {
      debugLog("No se pudo decodificar JWT para Employee_Id.", error);
    }

    return 0;
  };

  const handleCompleteSale = async () => {
    if (!totals.items) {
      setValidationError("Agrega productos antes de finalizar la venta.");
      return;
    }

    const stockLimitedItem = cartItems.find((item) => {
      if (item.stock === null) return false;
      const requestedQuantity = cartItems
        .filter(
          (candidate) =>
            candidate.productId === item.productId &&
            candidate.variantId === item.variantId,
        )
        .reduce((total, candidate) => total + candidate.quantity, 0);
      return getStockLimitMessage(item.stock, requestedQuantity) !== null;
    });
    if (stockLimitedItem) {
      const requestedQuantity = cartItems
        .filter(
          (item) =>
            item.productId === stockLimitedItem.productId &&
            item.variantId === stockLimitedItem.variantId,
        )
        .reduce((total, item) => total + item.quantity, 0);
      setValidationError(
        `${getStockLimitMessage(stockLimitedItem.stock, requestedQuantity)} de ${stockLimitedItem.name}`,
      );
      return;
    }

    if (
      discountSourceRef.current === "fixed" &&
      Number(fixedDiscount) > totals.subtotal
    ) {
      setValidationError("El descuento fijo no puede ser mayor al subtotal de la venta.");
      return;
    }

    if (
      Number.isNaN(discountValue) ||
      discountValue < 0 ||
      discountValue > 100
    ) {
      setValidationError("El descuento debe estar entre 0 y 100.");
      return;
    }

    if (payLater && (!selectedCustomerId || selectedTableId)) {
      setValidationError("Para cobrar después, selecciona un cliente y retira la mesa activa.");
      return;
    }
    const payments = !payLater && useSplitPayments ? splitPreview : undefined;
    if (!payLater && useSplitPayments && (!payments || payments.payments.length < 2
      || payments.cents !== Math.round(totals.total * 100))) {
      setValidationError("Combina al menos dos métodos y asigna el total exacto de la venta.");
      return;
    }
    const advance = Number(initialPayment.replace(",", "."));
    if (payLater && (!Number.isFinite(advance) || advance < 0 || advance >= totals.total)) {
      setValidationError("El abono inicial debe ser de $0 o mayor y menor al total de la venta.");
      return;
    }
    const { token } = getCurrentSession();
    const employeeId = token ? resolveEmployeeId(token) : 0;

    if (!token || !employeeId) {
      debugLog("Fallo de sesión al finalizar venta.", {
        hasToken: Boolean(token),
        storedEmployeeId: window.localStorage.getItem(EMPLOYEE_ID_KEY),
      });
      setValidationError(
        "No encontramos la sesión del empleado. Inicia sesión nuevamente para finalizar.",
      );
      return;
    }

    const lineItems = cartItems.map((item) => ({
      ...(item.variantId ? { Variant_Id: item.variantId } : { Product_Id: item.productId }),
      Quantity: item.quantity,
      Color_Id: item.colorId ?? undefined,
      Size_Id: item.sizeId ?? undefined,
    }));

    const checkoutPayload = {
      Customer_Id: selectedCustomerId ? Number(selectedCustomerId) : undefined,
      ...(payLater
        ? { Status: "PENDIENTE", AmountReceived: advance }
        : payments ? { PaymentSplits: payments.payments } : { PaymentMethod: paymentMethod }),
      Total: totals.total,
      Discount: discountValue,
      Tax: Boolean(salesTax && applyTax),
      TaxValue: salesTax && applyTax ? salesTax.value : null,
      IsPercent: salesTax && applyTax ? salesTax.isPercent : false,
      TotalTaxes: totals.total,
      TotalDiscount: totals.taxableBase,
      MoneyTipe: readPosCurrency().code,
    };

    setIsCompletingSale(true);
    setValidationError(null);
    setPlanUpgradePrompt(null);
    debugLog("Intentando finalizar venta.", {
      endpoint: selectedTableId ? "commands/branch" : "orders/branch",
      selectedTable: selectedTableName,
      employeeId,
      items: lineItems,
      total: totals.total,
      paymentMethod,
    });

    try {
      const tableId = selectedTableId ? Number(selectedTableId) : 0;
      const saleEndpoint = tableId
        ? `commands/branch/tables/${tableId}/checkout`
        : "orders/branch";
      const endpoint = payments ? `${saleEndpoint}/split-payments` : saleEndpoint;
      const payload = tableId
        ? checkoutPayload
        : { ...checkoutPayload, Status: payLater ? "PENDIENTE" : "ENTREGADO", Details: lineItems };
      const fingerprint = JSON.stringify({ endpoint, payload, ...(payments && tableId ? {lineItems} : {}) });


      if (tableId && (!payments || saleIdempotencyRef.current?.fingerprint !== fingerprint)) {
        await tableDraftSyncRef.current;
        // Fuerza la última versión del borrador antes de cobrar para evitar carreras entre effects.
        const draftResponse = await fetch(
          new URL(`restaurant/branch/tables/${tableId}/items`, API_BASE_URL).toString(),
          {
            method: "PUT",
            headers: buildPosAuthHeaders(token),
            body: JSON.stringify({ items: lineItems }),
          },
        );
        if (!draftResponse.ok) {
          const draftError = await draftResponse.json().catch(() => null) as { message?: string } | null;
          throw new Error(draftError?.message ?? "No pudimos guardar la comanda antes del cobro.");
        }
      }

      if (saleIdempotencyRef.current?.fingerprint !== fingerprint) {
        saleIdempotencyRef.current = { fingerprint, key: createIdempotencyKey() };
      }
      const idempotencyKey = saleIdempotencyRef.current.key;

      const response = await fetch(new URL(endpoint, API_BASE_URL).toString(), {
        method: "POST",
        headers: buildPosAuthHeaders(token, { idempotencyKey }),
        body: JSON.stringify(payload),
      });

      const responseData = (await response
        .json()
        .catch(() => null)) as SaleMutationResponse | null;

      if (!response.ok) {
        if (isFreePlanOrderLimitError(responseData)) {
          openPlanUpgradePrompt(responseData);
          return;
        }

        throw new Error(
          responseData?.message ??
            responseData?.error ??
            "No pudimos registrar la venta en la base de datos.",
        );
      }
      const operationId = tableId
        ? responseData?.data?.commandId ?? responseData?.commandId
        : responseData?.data?.orderId ?? responseData?.orderId;
      if (payments && !Number(operationId)) {
        throw new Error("No se pudo confirmar el pago combinado. Vuelve a intentar sin cambiar los importes.");
      }
      debugLog("Venta registrada correctamente.", responseData);
      saleIdempotencyRef.current = null;

      const folio = `RVK-${Date.now().toString().slice(-6)}`;
      const paymentMethodLabel = payLater ? "Cobrar después" :
        payments ? formatSplitPayments(payments.payments, amount => posMoneyFormatter.format(amount)) :
        PAYMENT_METHOD_OPTIONS.find((option) => option.value === paymentMethod)
          ?.label ?? paymentMethod;
      const printableItems: CompletedSaleLine[] = cartItems.map((item) => ({
        name: item.name,
        quantity: item.quantity,
        unitPrice: item.price,
        lineTotal: item.price * item.quantity,
      }));

      setTicket(
        `Venta ${folio} · ${paymentMethodLabel} · ${selectedTableName} · Total $${totals.total.toFixed(2)}`,
      );
      setTicketShareMessage("");
      setCompletedSale({
        commandId: Number(responseData?.data?.commandId ?? responseData?.commandId) || undefined,
        orderId: Number(responseData?.data?.orderId ?? responseData?.orderId) || undefined,
        folio,
        paymentMethodLabel,
        table: selectedTableName,
        subtotal: totals.subtotal,
        discount: totals.discount,
        taxAmount: totals.taxAmount,
        taxableBase: totals.taxableBase,
        taxDescription: salesTax?.description?.trim() || "Impuesto",
        total: totals.total,
        customerName: customers.find(
          (customer) => String(customer.id) === selectedCustomerId,
        )?.name,
        createdAt: new Date().toISOString(),
        items: printableItems,
        cashierName,
      });
      setCart({});
      setUseSplitPayments(false);
      setSplitAmounts({});
      setPayLater(false);
      setInitialPayment("0");
      setCatalogRevision((current) => current + 1);
      setDiscountPercent("0");
      setFixedDiscount("0");
      discountSourceRef.current = "percent";
      setPlanUpgradePrompt(null);
      setMobileStep("catalog");
    } catch (error) {
      setValidationError(
        error instanceof Error
          ? error.message
          : "No pudimos registrar la venta en la base de datos.",
      );
    } finally {
      setIsCompletingSale(false);
    }
  };

  const hasPrintableSaleData = (sale: CompletedSale): boolean => {
    const hasFolio = sale.folio.trim().length > 0;
    const hasTotal = Number.isFinite(sale.total) && sale.total > 0;
    const hasItems = Array.isArray(sale.items) && sale.items.length > 0;
    return hasFolio && hasTotal && hasItems;
  };

  const resolveVisitQrUrlForTicket = async (sale: CompletedSale): Promise<string | null> => {
    const saleId = sale.orderId ?? sale.commandId;
    if (!saleId) throw new Error("La venta debe estar guardada antes de generar su QR.");
    const { token, businessId } = getCurrentSession();
    if (!token || !businessId || !hasPosLoyaltyModule(couponsPlan)) return null;

    const couponsDomain =
      WEB_COUPONS_DOMAIN.trim().replace(/\/$/, "") ||
      (typeof window !== "undefined"
        ? window.location.origin
        : "https://ravekh.com");

    const response = await fetch(
      new URL(`${sale.orderId ? "orders" : "commands"}/${saleId}/visit-qr`, API_BASE_URL).toString(),
      {
        method: "POST",
        headers: buildPosAuthHeaders(token),
        body: JSON.stringify({quantity: 1, domain: couponsDomain}),
      },
    );

    const payload = (await response.json().catch(() => null)) as {
      tokens?: Array<{ token?: string; qrUrl?: string; url?: string }>;
      data?: {
        tokens?: Array<{ token?: string; qrUrl?: string; url?: string }>;
      };
    } | null;
    const firstToken = payload?.tokens?.[0] ?? payload?.data?.tokens?.[0];
    const qrUrl = String(firstToken?.qrUrl ?? firstToken?.url ?? "").trim();
    const tokenValue = String(firstToken?.token ?? "").trim();
    if (!response.ok) {
      throw new Error(
        "No fue posible generar el QR de visita para este ticket.",
      );
    }
    if (qrUrl) return qrUrl;
    if (tokenValue)
      return `${couponsDomain}/coupons/visits/redeem?token=${encodeURIComponent(tokenValue)}`;
    return null;
  };

  const handleShareSaleTicket = async (sale: CompletedSale) => {
    setTicketShareMessage("");
    try {
      const result = await shareSaleTicket(sale, quoteBusinessName);
      if (result === "downloaded") setTicketShareMessage("Ticket descargado. Puedes adjuntarlo desde tus archivos.");
    } catch (error) {
      setTicketShareMessage(error instanceof Error ? error.message : "No se pudo compartir el ticket.");
    }
  };

  const handlePrintSaleTicket = async (sale: CompletedSale) => {
    if (!hasPrintableSaleData(sale)) {
      setValidationError(
        "La venta no tiene datos suficientes para imprimir ticket (folio, items y total).",
      );
      return;
    }

    const { businessId: ticketBusinessId } = getCurrentSession();
    const settings = isFreeSalesPlan ? { ...DEFAULT_TICKET_CUSTOMIZATION, showVisitQr: false } : readTicketCustomization(ticketBusinessId);
    const configuredPrinters = readPosPrinters();
    const defaultPrinter = getDefaultPosPrinter(configuredPrinters);
    const resolvedPaper = defaultPrinter?.paperMm ?? "80";
    if (!defaultPrinter) {
      setUiMessage(
        "Se usa el formato de ticket de 80 mm. Elige la impresora en el diálogo de impresión.",
      );
    }

    const pageWidth = `${resolvedPaper}mm`;
    const printableLines = sale.items
      .map(
        (item) =>
          `<li><span>${escapeTicketHtml(item.name)} x${item.quantity}</span><strong>${posMoneyFormatter.format(item.lineTotal)}</strong></li>`,
      )
      .join("");
    const storeName = escapeTicketHtml(quoteBusinessName.trim() || "Mi negocio");
    const ticketLogoMarkup = settings.showLogo && /^https?:\/\//i.test(quoteLogoUrl.trim())
      ? `<img class="ticket-logo" src="${escapeTicketHtml(quoteLogoUrl.trim())}" alt="Logo de ${storeName}" />`
      : "";
    const saleDate = new Date(sale.createdAt);
    const safeSaleDate = Number.isNaN(saleDate.getTime())
      ? new Date()
      : saleDate;
    const saleDateLabel = safeSaleDate.toLocaleDateString("es-MX");
    const saleTimeLabel = safeSaleDate.toLocaleTimeString("es-MX");
    const printDate = new Date();
    let visitQrUrl: string | null = null;

    if (settings.showVisitQr && !isFreeSalesPlan && hasPosLoyaltyModule(couponsPlan)) {
      try {
        visitQrUrl = await resolveVisitQrUrlForTicket(sale);
      } catch (error) {
        setUiMessage(
          error instanceof Error
            ? error.message
            : "No se pudo generar el QR de visitas para este ticket.",
        );
      }
    }

    const visitQrMarkup = visitQrUrl
      ? `<section style="margin-top: 3mm; padding-top: 2mm; border-top: 1px dashed #d1d5db; text-align: center;">
          <p style="font-weight: 700; margin-bottom: 1.5mm;">Escanea para registrar tu visita</p>
          <img src="https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(visitQrUrl)}" alt="QR de visita" width="180" height="180" style="display:block;margin:0 auto 1.4mm;" />
          <p class="meta" style="word-break: break-all;">${escapeTicketHtml(visitQrUrl)}</p>
        </section>`
      : "";

    const html = `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>Ticket ${escapeTicketHtml(sale.folio)}</title>
    <style>
      @page { size: ${resolvedPaper}mm auto; margin: 3mm; }
      * { box-sizing: border-box; }
      body { margin: 0; font-family: Inter, Arial, sans-serif; color: #111827; background: #f8fafc; }
      .preview-actions { position: sticky; top: 0; z-index: 2; display: flex; justify-content: center; padding: 8px; background: #111827; }
      .preview-actions button { border: 0; border-radius: 999px; padding: 8px 14px; font-size: 12px; font-weight: 700; cursor: pointer; background: #22c55e; color: #052e16; }
      .ticket { width: ${pageWidth}; padding: 2mm; margin: 8px auto; background: #fff; }
      .ticket-logo { display: block; max-width: 70%; max-height: 22mm; margin: 0 auto 2mm; object-fit: contain; }
      h1 { margin: 0 0 2mm; font-size: 14px; text-align: center; }
      p { margin: 0 0 1.4mm; font-size: 11px; white-space: pre-wrap; overflow-wrap: anywhere; }
      ul { list-style: none; margin: 2mm 0; padding: 0; display: grid; gap: 1mm; }
      li { display: flex; justify-content: space-between; gap: 3mm; border-bottom: 1px dashed #d1d5db; padding-bottom: 1mm; font-size: 11px; }
      .total { font-size: 12px; font-weight: 700; margin-top: 1.6mm; }
      .meta { font-size: 10px; color: #4b5563; }
      @media print {
        body { background: #fff; }
        .preview-actions { display: none; }
        .ticket { margin: 0 auto; }
      }
    </style>
  </head>
  <body>
    <div class="preview-actions"><button type="button" onclick="window.print()">Imprimir ticket</button></div>
    <section class="ticket">
      ${ticketLogoMarkup}
      <h1>Ticket de venta</h1>
      <p><strong>Tienda:</strong> ${storeName}</p>
      ${isFreeSalesPlan ? "" : ticketContactHtml(settings, ticketBusiness.phone, ticketBusiness.address)}
      <p class="meta">Formato: ${resolvedPaper} mm</p>
      <p><strong>Folio:</strong> ${escapeTicketHtml(sale.folio)}</p>
      <p><strong>Fecha:</strong> ${saleDateLabel}</p>
      <p><strong>Hora:</strong> ${saleTimeLabel}</p>
      <p><strong>Impresión:</strong> ${printDate.toLocaleString("es-MX")}</p>
      <p><strong>Mesa:</strong> ${escapeTicketHtml(sale.table)}</p>
      ${settings.showPaymentMethod ? `<p><strong>Método:</strong> ${escapeTicketHtml(sale.paymentMethodLabel)}</p>` : ""}
      ${settings.showCashier ? `<p><strong>Vendedor:</strong> ${escapeTicketHtml(sale.cashierName || cashierName || "Vendedor")}</p>` : ""}
      <p><strong>Cliente:</strong> ${escapeTicketHtml(sale.customerName ?? "General")}</p>
      <ul>${printableLines}</ul>
      <p><strong>Subtotal:</strong> ${posMoneyFormatter.format(sale.subtotal)}</p>
      ${sale.discount > 0 ? `<p><strong>Descuento:</strong> -${posMoneyFormatter.format(sale.discount)}</p>` : ""}
      ${sale.taxAmount > 0 ? `<p><strong>Base gravable:</strong> ${posMoneyFormatter.format(sale.taxableBase)}</p>` : ""}
      ${sale.taxAmount > 0 ? `<p><strong>${escapeTicketHtml(sale.taxDescription || "Impuesto")}:</strong> ${posMoneyFormatter.format(sale.taxAmount)}</p>` : ""}
      <p class="total">Total: ${posMoneyFormatter.format(sale.total)}</p>
      ${ticketFooterHtml(settings)}
      ${visitQrMarkup}
    </section>
  </body>
</html>`;

    const opened = printHtmlDocument(`Ticket ${sale.folio}`, html);
    if (!opened) {
      setValidationError(
        "No pudimos abrir la ventana de impresión. Verifica permisos del navegador.",
      );
    }
  };

  const handleGenerateQuotePdf = () => {
    if (!quoteClientName.trim()) {
      setValidationError(
        "Agrega el nombre del cliente para generar la cotización.",
      );
      return;
    }
    if (cartItems.length === 0) {
      setValidationError(
        "Agrega productos al carrito para generar la cotización.",
      );
      return;
    }

    const quoteNumber = `COT-${Date.now().toString().slice(-6)}`;
    const subtotal = totals.subtotal;
    const tax = totals.taxAmount;
    const total = totals.total;
    const rows = cartItems
      .map(
        (item, index) => `
        <tr>
          <td>${index + 1}</td>
          <td>${item.name}</td>
          <td>${item.quantity}</td>
          <td>${posMoneyFormatter.format(item.price)}</td>
          <td>${posMoneyFormatter.format(item.price * item.quantity)}</td>
        </tr>
      `,
      )
      .join("");
    const logoMarkup = quoteLogoUrl.trim()
      ? `<img src="${quoteLogoUrl.trim()}" alt="Logo negocio" style="max-height:68px;max-width:160px;object-fit:contain;" />`
      : `<div style="font-weight:700;font-size:14px;">${quoteBusinessName.trim() || "Mi negocio"}</div>`;

    const html = `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>Cotización ${quoteNumber}</title>
    <style>
      @page { size: A4; margin: 12mm; }
      body { margin: 0; font-family: Inter, Arial, sans-serif; color: #111827; }
      .quote { width: 100%; }
      .head { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; border-bottom: 1px solid #e5e7eb; padding-bottom: 10px; margin-bottom: 14px; }
      h1 { margin: 0; font-size: 22px; }
      p { margin: 3px 0; font-size: 12px; }
      table { width: 100%; border-collapse: collapse; margin-top: 10px; }
      th, td { border: 1px solid #e5e7eb; padding: 7px; font-size: 12px; text-align: left; }
      th { background: #f8fafc; }
      .num { text-align: right; }
      .summary { margin-top: 12px; margin-left: auto; width: min(100%, 320px); }
      .summary p { display: flex; justify-content: space-between; }
      .summary .total { font-size: 16px; font-weight: 800; }
      .foot { margin-top: 16px; font-size: 11px; color: #6b7280; }
    </style>
  </head>
  <body>
    <section class="quote">
      <div class="head">
        <div>${logoMarkup}</div>
        <div>
          <h1>Cotización</h1>
          <p><strong>Folio:</strong> ${quoteNumber}</p>
          <p><strong>Cliente:</strong> ${quoteClientName.trim()}</p>
          <p><strong>Emisión:</strong> ${quoteIssueDate}</p>
          <p><strong>Vigencia:</strong> ${quoteValidUntil}</p>
        </div>
      </div>

      <table>
        <thead>
          <tr>
            <th>#</th>
            <th>Producto</th>
            <th>Cantidad</th>
            <th>Precio unitario</th>
            <th>Subtotal</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>

      <div class="summary">
        <p><span>Subtotal</span><strong>${posMoneyFormatter.format(subtotal)}</strong></p>
        <p><span>Impuesto</span><strong>${posMoneyFormatter.format(tax)}</strong></p>
        <p class="total"><span>Total</span><strong>${posMoneyFormatter.format(total)}</strong></p>
      </div>

      <p class="foot">Esta cotización respeta precios hasta la fecha de vigencia indicada.</p>
    </section>
  </body>
</html>`;

    const opened = printHtmlDocument(`Cotización ${quoteNumber}`, html);
    if (!opened) {
      setValidationError(
        "No pudimos abrir la ventana para generar PDF de cotización.",
      );
      return;
    }
    setUiMessage(
      `Cotización ${quoteNumber} lista. En la ventana de impresión selecciona “Guardar como PDF”.`,
    );
  };

  const hasSelectableVariants = variantSelection?.variants.some(variant => variant.id !== null) ?? false;

  return (
    <PosV2Shell title="Ravekh">
      <section className="pos-v2-sales-home pos-v2-sales-layout">
        <div
          className="pos-v2-sales-home__mobile-steps"
          role="tablist"
          aria-label="Flujo de venta"
        >
          {mobileSteps.map(({ key, label, helper, Icon }) => {
            const active = mobileStep === key;

            return (
              <button
                key={key}
                type="button"
                className={active ? "is-active" : ""}
                onClick={() => setMobileStep(key)}
                aria-current={active ? "step" : undefined}
              >
                <span
                  className="pos-v2-sales-home__mobile-step-icon"
                  aria-hidden="true"
                >
                  <Icon active={active} />
                </span>
                <span className="pos-v2-sales-home__mobile-step-label">
                  {label}
                </span>
                {helper ? <small>{helper}</small> : null}
              </button>
            );
          })}
        </div>

        <section
          className={`pos-v2-sales-home__catalog ${mobileStep === "catalog" ? "is-mobile-active" : ""}`}
        >
          <div className="pos-v2-sales-home__toolbar">
            <div className="pos-v2-sales-home__toolbar-actions">
              <button
                type="button"
                className="pos-v2-sales-home__back-main"
                onClick={() => navigate(-1)}
              >
                ← Regresar
              </button>
            </div>

            <div className="pos-v2-sales-home__search">
              <input autoCorrect="on" spellCheck={true}
                value={search}
                onChange={(event) => { setSearch(event.target.value); setCurrentPage(1); }}
                placeholder="Buscar producto"
              />
            </div>

            <div
              className="pos-v2-sales-home__view-switch"
              role="group"
              aria-label="Tipo de vista"
            >
              <button
                type="button"
                className={isGrid ? "is-active" : ""}
                onClick={() => setIsGrid(true)}
              >
                Grid
              </button>
              <button
                type="button"
                className={!isGrid ? "is-active" : ""}
                onClick={() => setIsGrid(false)}
              >
                Lista
              </button>
            </div>
          </div>

          <div className="pos-v2-sales-home__categories">
            {categoryOptions.map((item) => {
              const active = item.key === categoryKey;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setCategoryKey(item.key)}
                  className={active ? "is-active" : ""}
                  aria-current={active ? "true" : undefined}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

{productsError ? (
            <p className="pos-v2-sales-home__error">{productsError}</p>
          ) : null}
          <div
            className={`pos-v2-sales-home__products ${isGrid ? "is-grid" : "is-list"}`}
          >
            {loadingProducts && filteredProducts.length === 0 ? Array.from({length: 8}, (_, index) => (
              <article key={index} className={`pos-v2-sales-home__product-card pos-v2-sales-home__product-skeleton ${!isGrid ? "is-list-item" : ""}`} aria-label="Cargando productos" aria-busy="true">
                <div className="pos-v2-sales-home__product-image-placeholder" aria-hidden="true" />
                <div className="pos-v2-sales-home__product-content" aria-hidden="true">
                  <p className="pos-v2-sales-home__product-category"><span className="pos-v2-sales-home__skeleton-text">Categoría</span></p>
                  <h3><span className="pos-v2-sales-home__skeleton-text">Nombre del producto</span></h3>
                  <small><span className="pos-v2-sales-home__skeleton-text">Disponibles</span></small>
                </div>
                <div className="pos-v2-sales-home__product-side" aria-hidden="true">
                  <strong><span className="pos-v2-sales-home__skeleton-text">$000.00</span></strong>
                  <button type="button" disabled tabIndex={-1}><span className="pos-v2-sales-home__skeleton-text">Agregar</span></button>
                </div>
              </article>
            )) : null}
            {filteredProducts.map((product) => {
              const sellableVariants = product.variants.filter(
                (variant) => variant.stock === null || variant.stock > 0,
              );
              const hasBaseStock = product.stock === null || product.stock > 0;
              const isOutOfStock = !hasBaseStock && sellableVariants.length === 0;
              const shouldShowImage =
                Boolean(product.image) && !imageLoadErrors[product.id];

              return (
                <article
                  key={product.id}
                  className={`pos-v2-sales-home__product-card ${!isGrid ? "is-list-item" : ""}`}
                >
                  {shouldShowImage ? (
                    <img
                      src={product.image}
                      alt={product.name}
                      className="pos-v2-sales-home__product-image"
                      loading="lazy"
                      decoding="async"
                      onError={() => {
                        setImageLoadErrors((current) => ({
                          ...current,
                          [product.id]: true,
                        }));
                      }}
                    />
                  ) : (
                    <div
                      className="pos-v2-sales-home__product-image-placeholder"
                      aria-hidden="true"
                    >
                      {product.name.slice(0, 1).toUpperCase()}
                    </div>
                  )}
                  <div className="pos-v2-sales-home__product-content">
                    <p className="pos-v2-sales-home__product-category">
                      {product.category}
                    </p>
                    <h3>{product.name}</h3>
                    {product.variants.length > 0 ? (
                      <small className="pos-v2-sales-home__variant-badge">
                        {sellableVariants.length}/{product.variants.length}{" "}
                        variantes disponibles
                      </small>
                    ) : null}
                    {product.variants.length === 0 && product.stock !== null ? (
                      <small>{formatRemainingStock(product.stock)}</small>
                    ) : null}
                  </div>
                  <div className="pos-v2-sales-home__product-side">
                    {product.originalPrice !== undefined ? <del className="pos-v2-sales-home__original-price">{posMoneyFormatter.format(product.originalPrice)}</del> : null}
                    <strong>{posMoneyFormatter.format(product.price)}</strong>
                    <button
                      type="button"
                      onClick={() => void addToCart(product)}
                      disabled={isOutOfStock}
                    >
                      {product.variants.length > 0
                        ? "Elegir variante"
                        : "Agregar"}
                    </button>
                  </div>
                </article>
              );
            })}

            {!loadingProducts &&
            !productsError &&
            filteredProducts.length === 0 ? (
              <p className="pos-v2-sales-home__empty">
                No encontramos productos para esta categoría.
              </p>
            ) : null}
          </div>

          {!loadingProducts && !productsError && totalPages > 1 ? (
            <nav
              className="pos-v2-sales-home__pagination"
              aria-label="Paginación de productos"
            >
              {search.trim().length >= 2 ? (
                <span>Búsqueda en la sucursal</span>
              ) : null}
              <button
                type="button"
                onClick={() => {
                  setCurrentPage((page) => Math.max(1, page - 1));
                  scrollToProductsTop();
                }}
                disabled={!hasPrevPage}
              >
                Anterior
              </button>
              <span>
                Página {currentPage} de {totalPages}
              </span>
              <label className="pos-v2-sales-home__pagination-goto">
                Ir a
                <input
                  type="number"
                  min={1}
                  max={totalPages}
                  value={pageInput}
                  onChange={(event) => setPageInput(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      goToPage();
                    }
                  }}
                />
                <button
                  type="button"
                  onClick={goToPage}
                >
                  Ir
                </button>
              </label>
              <button
                type="button"
                onClick={() => {
                  setCurrentPage((page) => page + 1);
                  scrollToProductsTop();
                }}
                disabled={!hasNextPage}
              >
                Siguiente
              </button>
            </nav>
          ) : null}
        </section>

        <aside
          className={`pos-v2-sales-home__cart-panel ${mobileStep === "cart" || mobileStep === "checkout" ? "is-mobile-active" : ""} ${mobileStep === "checkout" ? "is-checkout" : ""}`}
        >
          <div
            className={`pos-v2-sales-home__cart-content ${mobileStep === "cart" ? "is-mobile-active" : ""}`}
          >
            <div className="pos-v2-sales-home__cart-mobile-actions">
              <button
                type="button"
                className="pos-v2-sales-home__back"
                onClick={() => setMobileStep("catalog")}
              >
                Regresar
              </button>
            </div>

            <header className="pos-v2-sales-home__cart-heading"><h2>Carrito</h2>{selectedTableId ? <span>{selectedTableName}</span> : null}</header>

            {cartItems.length === 0 ? (
              <div className="pos-v2-sales-home__cart-empty"><FiShoppingBag size={32} aria-hidden="true" /><strong>Tu carrito está vacío</strong><p>Agrega productos para comenzar una venta.</p></div>
            ) : null}

            {cartItems.length > 0 ? (
              <ul className="pos-v2-sales-home__cart-list">
                {cartItems.map((item) => (
                  <li key={item.cartKey}>
                    <div>
                      <p>{item.name}</p>
                      <small>
                        {[
                          item.variantLabel,
                          item.colorLabel ? `Color ${item.colorLabel}` : null,
                          item.sizeLabel ? `Talla ${item.sizeLabel}` : null,
                        ]
                          .filter(Boolean)
                          .join(" · ") || "Sin variante"}
                      </small>
                      {item.stock !== null ? (
                        <small>{formatRemainingStock(item.stock)}</small>
                      ) : null}
                    </div>
                    <div className="pos-v2-sales-home__qty-controls">
                      <button
                        type="button"
                        className="is-danger flex items-center justify-center"
                        onClick={() => updateQuantity(item.cartKey, -1)}
                        aria-label={
                          item.quantity > 1
                            ? `Quitar una pieza de ${item.name}`
                            : `Eliminar ${item.name} del carrito`
                        }
                      >
                        {item.quantity > 1 ? (
                          "-1"
                        ) : (
                          <FiTrash2 size={14} color="var(--pos-v2-danger-text)" />
                        )}
                      </button>
                      <input
                        type="number"
                        min="0"
                        max={item.stock ?? undefined}
                        className="flex items-center justify-center"
                        value={item.quantity}
                        onChange={(event) =>
                          setQuantity(item.cartKey, Number(event.target.value))
                        }
                        aria-label={`Cantidad de ${item.name}`}
                      />
                      <button
                        type="button"
                        onClick={() => updateQuantity(item.cartKey, 1)}
                      >
                        +1
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            ) : null}

            <div className="pos-v2-sales-home__totals" aria-label="Resumen del carrito">
              {cartItems.length > 0 ? <>
              <p>
                <span>Subtotal</span>
                <strong>{posMoneyFormatter.format(totals.subtotal)}</strong>
              </p>
              <p>
                <span>Descuento</span>
                <strong>-{posMoneyFormatter.format(totals.discount)}</strong>
              </p>
              {salesTax && applyTax ? (
                <p>
                  <span>{salesTax.description}</span>
                  <strong>{posMoneyFormatter.format(totals.taxAmount)}</strong>
                </p>
              ) : null}
              </> : null}
              <p className="is-total">
                <span>Total</span>
                <strong>{posMoneyFormatter.format(totals.total)}</strong>
              </p>
            </div>

            <button
              type="button"
              className="pos-v2-sales-home__continue"
              onClick={() => setMobileStep("checkout")}
              disabled={!totals.items}
            >
              Continuar a cobro
            </button>
          </div>

          <div
            className={`pos-v2-sales-home__checkout pos-v2-sales-home__checkout-content ${mobileStep === "checkout" ? "is-mobile-active" : ""}`}
          >
            <h3>Cobro</h3>
            <div className="pos-v2-sales-home__discount-fields">
              <label>
                Descuento (%)
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="0.01"
                  value={discountPercent}
                  onChange={(event) => {
                    discountSourceRef.current = "percent";
                    setDiscountPercent(event.target.value);
                    setValidationError(null);
                  }}
                />
              </label>
              <label>
                Fijo ({readPosCurrency().code})
                <input
                  type="number"
                  min="0"
                  max={totals.subtotal}
                  step="0.01"
                  value={fixedDiscount}
                  onChange={(event) => {
                    const value = event.target.value;
                    discountSourceRef.current = "fixed";
                    setFixedDiscount(value);
                    setDiscountPercent(
                      formatDiscountInput(
                        totals.subtotal > 0
                          ? (Number(value) / totals.subtotal) * 100
                          : 0,
                      ),
                    );
                    setValidationError(null);
                  }}
                />
              </label>
            </div>

            {!payLater && <div
              className="pos-v2-sales-home__payment-methods"
              role="group"
              aria-label="Selecciona método de pago"
            >
              {PAYMENT_METHOD_OPTIONS.map(({ value, label, Icon }) => {
                const isActive = !useSplitPayments && paymentMethod === value;
                return (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={isActive}
                    className={isActive ? "is-active" : ""}
                    disabled={isCompletingSale}
                    onClick={() => {
                      setUseSplitPayments(false);
                      setPaymentMethod(value);
                      setValidationError(null);
                    }}
                  >
                    <Icon size={16} />
                    {label}
                  </button>
                );
              })}
              <button
                type="button"
                aria-pressed={useSplitPayments}
                disabled={isCompletingSale}
                className={useSplitPayments ? "is-active" : ""}
                onClick={() => {
                  setUseSplitPayments(current => !current);
                  setValidationError(null);
                }}
              >
                <FiRepeat size={16} />
                Combinar pagos
              </button>
            </div>}

            {!payLater && useSplitPayments && (
              <fieldset className="pos-v2-sales-home__split-payments" disabled={isCompletingSale}>
                <legend>Importe por método</legend>
                {splitPaymentOptions.map(method => (
                  <label key={method}>
                    {splitPaymentLabels[method]}
                    <input
                      inputMode="decimal"
                      placeholder="0.00"
                      maxLength={12}
                      value={splitAmounts[method] ?? ""}
                      onChange={event => {
                        const amount = event.target.value;
                        setSplitAmounts(current => ({...current, [method]: amount}));
                        setValidationError(null);
                      }}
                    />
                  </label>
                ))}
                <p role="status">
                  {!splitPreview ? "Introduce importes válidos con hasta dos decimales."
                    : splitRemaining < 0 ? `Excedente: ${posMoneyFormatter.format(-splitRemaining / 100)}`
                      : splitRemaining === 0 && splitPreview.payments.length < 2
                        ? "Asigna parte del total a un segundo método."
                        : `Por asignar: ${posMoneyFormatter.format(splitRemaining / 100)}`}
                </p>
              </fieldset>
            )}

            <label>
              Zona de mesas
              <select
                value={selectedTableZoneId}
                onChange={(event) => {
                  if (isFreeSalesPlan) {
                    openSalesRelationUpgradeModal();
                    return;
                  }
                  setSelectedTableZoneId(event.target.value);
                }}
                disabled={areSalesRelationSelectorsLocked || loadingTables}
              >
                {tableZones.length === 0 ? (
                  <option value="">Sin zonas activas</option>
                ) : (
                  tableZones.map((zone) => (
                    <option key={zone.id} value={zone.id}>
                      {zone.name}
                    </option>
                  ))
                )}
              </select>
            </label>

            <label>
              Mesa
              <select
                value={selectedTableId}
                onChange={(event) => { handleSelectTable(event.target.value); if (event.target.value) setPayLater(false); }}
                disabled={areSalesRelationSelectorsLocked || loadingTables || (!isFreeSalesPlan && !selectedTableZoneId)}
              >
                <option value="">Sin mesa (orden directa)</option>
                {visibleTables.map((table) => (
                  <option key={table.id} value={table.id}>
                    {table.name}
                  </option>
                ))}
              </select>
            </label>

            {hasCustomers ? (
              <label>
                Cliente (opcional)
                <select
                  value={selectedCustomerId}
                  onChange={(event) => {
                    if (areSalesRelationSelectorsLocked) return;
                    if (isFreeSalesPlan && event.target.value) {
                      openSalesRelationUpgradeModal();
                      return;
                    }
                    setSelectedCustomerId(event.target.value);
                    if (!event.target.value) setPayLater(false);
                  }}
                  disabled={areSalesRelationSelectorsLocked}
                >
                  <option value="">Venta general</option>
                  {customers.map((customer) => (
                    <option key={customer.id} value={customer.id}>
                      {customer.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            {Boolean(selectedCustomerId) && !selectedTableId && (
              <div className="pos-v2-sales-home__credit-control">
                <label className="pos-v2-sales-home__credit-row">
                  <span className="pos-v2-sales-home__credit-label">Cobrar después</span>
                  <input
                    className="pos-v2-sales-home__credit-checkbox"
                    type="checkbox"
                    role="switch"
                    aria-label="Cobrar después"
                    checked={payLater}
                    onChange={(event) => {
                      setPayLater(event.target.checked);
                      if (!event.target.checked) setInitialPayment("0");
                      setValidationError(null);
                    }}
                  />
                  <span className="pos-v2-sales-home__credit-switch" aria-hidden="true" />
                </label>
                {payLater && (
                  <div className="pos-v2-sales-home__credit-advance">
                    <label htmlFor="credit-initial-payment">Abono inicial</label>
                    <input
                      id="credit-initial-payment"
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="0.01"
                      max={Math.max(0, totals.total - 0.01)}
                      value={initialPayment}
                      onChange={(event) => {
                        setInitialPayment(event.target.value);
                        setValidationError(null);
                      }}
                    />
                    <small>Saldo pendiente: {posMoneyFormatter.format(totals.total - (Number(initialPayment) || 0))}</small>
                  </div>
                )}
              </div>
            )}
            {isFreeSalesPlan ? (
              <small className="pos-v2-sales-home__customer-hint">
                Mesas, zonas y clientes están disponibles desde un plan superior.
              </small>
            ) : !customersError && hasCustomers ? (
              <small className="pos-v2-sales-home__customer-hint">
                Puedes vincular la venta a cliente para historial y recompensas.
              </small>
            ) : null}
            {salesTax ? (
              <section
                className="pos-v2-sales-home__tax-card"
                aria-label="Impuesto de venta"
              >
                <div>
                  <strong>{salesTax.description}</strong>
                  <small>
                    {salesTax.isPercent
                      ? `${salesTax.value}%`
                      : posMoneyFormatter.format(salesTax.value)}
                  </small>
                </div>
                {salesTax.canBeRemovedAtSale ? (
                  <label className="pos-v2-sales-home__tax-toggle">
                    <span>Aplicar impuesto</span>
                    <span className="pos-v2-sales-home__toggle">
                      <input
                        type="checkbox"
                        checked={applyTax}
                        onChange={(event) => setApplyTax(event.target.checked)}
                      />
                      <span
                        className="pos-v2-sales-home__toggle-slider"
                        aria-hidden="true"
                      />
                    </span>
                  </label>
                ) : (
                  <span className="pos-v2-sales-home__tax-lock">
                    Impuesto obligatorio
                  </span>
                )}
              </section>
            ) : null}
            {taxError ? (
              <small className="pos-v2-sales-home__tax-error">{taxError}</small>
            ) : null}

            <div className="pos-v2-sales-home__totals">
              <p>
                <span>Subtotal</span>
                <strong>{posMoneyFormatter.format(totals.subtotal)}</strong>
              </p>
              <p>
                <span>Descuento</span>
                <strong>-{posMoneyFormatter.format(totals.discount)}</strong>
              </p>
              {salesTax && applyTax ? (
                <p>
                  <span>{salesTax.description}</span>
                  <strong>{posMoneyFormatter.format(totals.taxAmount)}</strong>
                </p>
              ) : null}
              <p className="is-total">
                <span>Total</span>
                <strong>{posMoneyFormatter.format(totals.total)}</strong>
              </p>
            </div>

            <div className="pos-v2-sales-home__checkout-actions">
              <button
                type="button"
                className="pos-v2-sales-home__complete"
                onClick={handleCompleteSale}
                disabled={!totals.items || isCompletingSale}
              >
                {isCompletingSale ? "Finalizando..." : "Finalizar venta"}
              </button>

              <button
                type="button"
                className="pos-v2-sales-home__back"
                onClick={() => setMobileStep("cart")}
              >
                Regresar al carrito
              </button>
            </div>

            <section
              className="pos-v2-sales-home__quote-card"
              aria-label="Generador de cotización"
            >
              <h4>Cotización (PDF)</h4>
              <label>
                Nombre del cliente
                <input autoCorrect="on" spellCheck={true}
                  value={quoteClientName}
                  onChange={(event) => setQuoteClientName(event.target.value)}
                  placeholder="Ej. María López"
                />
              </label>
              <small className="pos-v2-sales-home__customer-hint">
                Negocio: <strong>{quoteBusinessName || "Mi negocio"}</strong>
                {quoteLogoUrl ? " · Logo cargado" : " · Sin logo configurado"}
              </small>
              <div className="pos-v2-sales-home__quote-dates">
                <label>
                  Fecha de emisión
                  <input
                    type="date"
                    value={quoteIssueDate}
                    onChange={(event) => setQuoteIssueDate(event.target.value)}
                  />
                </label>
                <label>
                  Vigencia de cotización
                  <input
                    type="date"
                    value={quoteValidUntil}
                    onChange={(event) => setQuoteValidUntil(event.target.value)}
                  />
                </label>
              </div>
              <button
                type="button"
                className="pos-v2-sales-home__quote-btn"
                onClick={handleGenerateQuotePdf}
                disabled={cartItems.length === 0}
              >
                Generar cotización PDF
              </button>
            </section>

            {validationError ? (
              <p className="pos-v2-sales-home__error">{validationError}</p>
            ) : null}
            {ticket ? (
              <p className="pos-v2-sales-home__ticket">{ticket}</p>
            ) : null}
          </div>
        </aside>
      </section>

      {uiMessage ? (
        <p className="pos-v2-sales-home__info" role="status" aria-live="polite">
          {uiMessage}
        </p>
      ) : null}

      {variantSelection ? (
        <section
          className="pos-v2-sales-home__variant-modal"
          role="dialog"
          aria-modal="true"
          aria-label={hasSelectableVariants ? "Seleccionar variante" : "Seleccionar talla"}
          onClick={() => setVariantSelection(null)}
        >
          <article
            className="pos-v2-sales-home__variant-modal-card"
            onClick={(event) => event.stopPropagation()}
          >
            <header>
              <h3>{variantSelection.product.name}</h3>
              <p>
                {hasSelectableVariants
                  ? "Selecciona la presentación y cantidad que deseas agregar."
                  : "Selecciona la talla y cantidad que deseas agregar."}
              </p>
            </header>

            <div className="pos-v2-sales-home__variant-summary">
              <span>
                {hasSelectableVariants ? `${variantSelection.variants.length} opciones de presentación` : "Producto con tallas"}
              </span>
              <span>El color se toma del producto/variante</span>
              <span>
                {(variantSelection.extras?.TALLA.length ?? 0) > 0
                  ? "Talla requerida"
                  : "Sin talla obligatoria"}
              </span>
            </div>

            {variantSelection.extras ? (
              <div className="pos-v2-sales-home__variant-filters">
                {variantSelection.extras.TALLA.length > 0 ? (
                  <label>
                    Talla
                    <select
                      value={variantSelection.selectedSizeId ?? ""}
                      onChange={(event) => {
                        const value = event.target.value
                          ? Number(event.target.value)
                          : null;
                        setVariantSelection((current) =>
                          current
                            ? { ...current, selectedSizeId: value }
                            : null,
                        );
                        setVariantModalError(null);
                      }}
                    >
                      <option value="">Selecciona talla</option>
                      {variantSelection.extras.TALLA.map((size) => (
                        <option key={size.id} value={size.id}>
                          {size.description}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
              </div>
            ) : null}

            <p className="pos-v2-sales-home__variant-section-label">
              {hasSelectableVariants ? "Variantes disponibles" : "Producto"}
            </p>
            <div
              className="pos-v2-sales-home__variant-options"
              role="radiogroup"
              aria-label={hasSelectableVariants ? "Variantes disponibles" : "Producto"}
            >
              {variantSelection.variants.length > 0 ? (
                variantSelection.variants.map((variant) => {
                  const optionKey = toCartKey(
                    variantSelection.product.id,
                    variant.id,
                  );
                  const isActive =
                    variantSelection.selectedVariantKeys.includes(optionKey);
                  const quantity = Math.max(
                    1,
                    Math.floor(variantSelection.quantities[optionKey] ?? 1),
                  );
                  const chips = [variant.color, variant.size]
                    .filter(Boolean)
                    .join(" · ");
                  const stockLabel =
                    variant.stock == null
                      ? null
                      : formatRemainingStock(variant.stock);

                  return (
                    <div
                      key={optionKey}
                      className={`pos-v2-sales-home__variant-option ${isActive ? "is-active" : ""}`}
                    >
                      <input
                        type="checkbox"
                        checked={isActive}
                        onChange={() => {
                          toggleVariantSelection(optionKey);
                        }}
                        aria-label={`Seleccionar ${variant.id === null ? "producto" : "variante"} ${variant.description || variantSelection.product.name}`}
                      />
                      <button
                        type="button"
                        className={isActive ? "is-active" : ""}
                        aria-pressed={isActive}
                        onClick={() => {
                          toggleVariantSelection(optionKey);
                        }}
                      >
                        <strong>{variant.description || "Variante"}</strong>
                        <small>{chips || "Sin atributos adicionales"}</small>
                        <small>{stockLabel}</small>
                        <span>{posMoneyFormatter.format(variant.price)}</span>
                      </button>
                      <div
                        className="pos-v2-sales-home__variant-row-qty"
                        aria-label={`Cantidad para ${variant.description || "variante"}`}
                      >
                        <button
                          type="button"
                          className="is-secondary"
                          onClick={() => {
                            setVariantSelection((current) => {
                              if (!current) return null;
                              const currentQty = Math.max(
                                1,
                                Math.floor(current.quantities[optionKey] ?? 1),
                              );
                              return {
                                ...current,
                                selectedVariantKeys: current.selectedVariantKeys.includes(optionKey) ? current.selectedVariantKeys : [...current.selectedVariantKeys, optionKey],
                                quantities: {
                                  ...current.quantities,
                                  [optionKey]: Math.max(1, currentQty - 1),
                                },
                              };
                            });
                          }}
                        >
                          -1
                        </button>
                        <input
                          type="number"
                          min="1"
                          max={variant.stock ?? undefined}
                          value={quantity}
                          onChange={(event) => {
                            const value = Number(event.target.value);
                            setVariantSelection((current) => {
                              if (!current) return null;
                              return {
                                ...current,
                                selectedVariantKeys: current.selectedVariantKeys.includes(optionKey) ? current.selectedVariantKeys : [...current.selectedVariantKeys, optionKey],
                                quantities: {
                                  ...current.quantities,
                                  [optionKey]: Math.max(
                                    1,
                                    clampSaleQuantityToStock(
                                      Number.isFinite(value) && value > 0
                                        ? value
                                        : 1,
                                      variant.stock,
                                    ),
                                  ),
                                },
                              };
                            });
                          }}
                        />
                        <button
                          type="button"
                          className="is-secondary"
                          onClick={() => {
                            setVariantSelection((current) => {
                              if (!current) return null;
                              const currentQty = Math.max(
                                1,
                                Math.floor(current.quantities[optionKey] ?? 1),
                              );
                              return {
                                ...current,
                                selectedVariantKeys: current.selectedVariantKeys.includes(optionKey) ? current.selectedVariantKeys : [...current.selectedVariantKeys, optionKey],
                                quantities: {
                                  ...current.quantities,
                                  [optionKey]: Math.max(
                                    1,
                                    clampSaleQuantityToStock(
                                      currentQty + 1,
                                      variant.stock,
                                    ),
                                  ),
                                },
                              };
                            });
                          }}
                        >
                          +1
                        </button>
                      </div>
                    </div>
                  );
                })
              ) : (
                <p className="pos-v2-sales-home__empty">
                  Sin variantes: se agregará el producto base.
                </p>
              )}
            </div>

            <p className="pos-v2-sales-home__variant-selected">
              Selección:{" "}
              <strong>
                {variantSelection.variants.filter(item =>
                  variantSelection.selectedVariantKeys.includes(toCartKey(variantSelection.product.id, item.id)),
                ).map(item => item.description || variantSelection.product.name).join(", ") || "Sin seleccionar"}
              </strong>
            </p>

            <footer>
              <button
                type="button"
                className="is-secondary"
                onClick={() => setVariantSelection(null)}
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={confirmVariantSelection}
                disabled={
                  variantSelection.variants.length > 0 &&
                  variantSelection.selectedVariantKeys.length === 0
                }
              >
                Confirmar y agregar
              </button>
            </footer>
            {variantModalError ? (
              <p className="pos-v2-sales-home__error">{variantModalError}</p>
            ) : null}
          </article>
        </section>
      ) : null}

      {totals.items > 0 ? (
        <button
          type="button"
          className="pos-v2-sales-home__mobile-order-resume"
          onClick={() => setMobileStep("cart")}
        >
          <span>{totals.items} prod.</span>
          <strong>{posMoneyFormatter.format(totals.total)}</strong>
          <em>Ver mesa</em>
        </button>
      ) : null}

      {hasTableSelection ? (
        <div
          className="pos-v2-sales-home__tables-bar"
          aria-label="Barra de mesas"
        >
          {loadingTables ? (
            <SkeletonRows count={4} label="Cargando mesas"><button type="button" disabled><SkeletonText /></button></SkeletonRows>
          ) : (
            <>
              <button
                type="button"
                className={!selectedTableId ? "is-active" : ""}
                onClick={() => handleSelectTable("")}
                disabled={areSalesRelationSelectorsLocked}
              >
                Sin mesa
              </button>
              {visibleTables.map((table) => {
                const isActive = String(table.id) === selectedTableId;
                const isOccupied = isActive && totals.items > 0;

                return (
                  <button
                    key={table.id}
                    type="button"
                    className={`${isActive ? "is-active" : ""} ${isOccupied ? "is-occupied" : ""}`.trim()}
                    onClick={() => handleSelectTable(String(table.id))}
                    disabled={areSalesRelationSelectorsLocked}
                  >
                    {table.name}
                  </button>
                );
              })}
            </>
          )}
        </div>
      ) : null}

      <div className="pos-v2-sales-home__mobile-summary-dock">
        {hasTableSelection ? (
          <button type="button" onClick={() => setIsMobileTablesOpen(true)} disabled={areSalesRelationSelectorsLocked}>
            Mesas
          </button>
        ) : null}
        <button
          type="button"
          className="is-summary"
          onClick={() => setMobileStep("cart")}
        >
          {totals.items.toFixed(2)}x Items = {posMoneyFormatter.format(totals.total)}
        </button>
      </div>

      {isMobileTablesOpen && hasTableSelection ? (
        <div
          className="pos-v2-sales-home__tables-modal"
          role="dialog"
          aria-modal="true"
          aria-label="Seleccionar mesa"
        >
          <div className="pos-v2-sales-home__tables-modal-card">
            <div className="pos-v2-sales-home__tables-modal-header">
              <h3>Selecciona mesa</h3>
              <button
                type="button"
                onClick={() => setIsMobileTablesOpen(false)}
              >
                Cerrar
              </button>
            </div>

            <div className="pos-v2-sales-home__tables-modal-grid">
              {loadingTables ? (
                <SkeletonRows count={6} label="Cargando mesas"><button type="button" disabled><SkeletonText /></button></SkeletonRows>
              ) : (
                visibleTables.map((table) => {
                  const isActive = String(table.id) === selectedTableId;
                  return (
                    <button
                      key={table.id}
                      type="button"
                      className={isActive ? "is-active" : ""}
                      onClick={() => {
                        handleSelectTable(String(table.id));
                        setIsMobileTablesOpen(false);
                        setMobileStep("catalog");
                      }}
                      disabled={areSalesRelationSelectorsLocked}
                    >
                      {table.name}
                    </button>
                  );
                })
              )}
              {!loadingTables ? (
                <button
                  type="button"
                  className={!selectedTableId ? "is-active" : ""}
                  onClick={() => {
                    handleSelectTable("");
                    setIsMobileTablesOpen(false);
                    setMobileStep("catalog");
                  }}
                  disabled={areSalesRelationSelectorsLocked}
                >
                  Sin mesa (orden directa)
                </button>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {tablesError ? (
        <p className="pos-v2-sales-home__error">{tablesError}</p>
      ) : null}

      {planUpgradePrompt ? (
        <section
          className="pos-v2-sales-home__plan-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pos-v2-sales-home-plan-title"
          onClick={() => setPlanUpgradePrompt(null)}
        >
          <article
            className="pos-v2-sales-home__plan-modal-card"
            onClick={(event) => event.stopPropagation()}
          >
            <span className="pos-v2-sales-home__plan-eyebrow">
              Límite mensual alcanzado
            </span>
            <h3 id="pos-v2-sales-home-plan-title">
              Necesitas subir de plan para seguir vendiendo
            </h3>
            <p>{planUpgradePrompt.message}</p>

            <div className="pos-v2-sales-home__plan-stats">
              <article>
                <span>Plan actual</span>
                <strong>GRATUITO</strong>
              </article>
              <article>
                <span>Ventas usadas</span>
                <strong>
                  {planUpgradePrompt.totalOrders ??
                    planUpgradePrompt.limit}
                  /{planUpgradePrompt.limit}
                </strong>
              </article>
            </div>

            <p className="pos-v2-sales-home__plan-note">
              La venta no se registró ni se descontó stock. Sube de plan para
              continuar con la misma venta.
            </p>

            <div className="pos-v2-sales-home__plan-actions">
              <button
                type="button"
                className="is-secondary"
                onClick={() => setPlanUpgradePrompt(null)}
              >
                Ahora no
              </button>
              <button type="button" onClick={handleOpenSalesPlanCheckout}>
                Actualizar plan
              </button>
            </div>
          </article>
        </section>
      ) : null}

      <FeatureUnlockModal
        open={Boolean(salesPlanUnlockModal)}
        onClose={() => setSalesPlanUnlockModal(null)}
        title={salesPlanUnlockModal?.title}
        message={salesPlanUnlockModal?.message}
        buttonText={salesPlanUnlockModal?.buttonText}
        unlockFeature={salesPlanUnlockModal?.unlockFeature}
        onPaymentSuccess={() => {
          setSalesPlanUnlockModal(null);
        }}
      />

      {completedSale ? (
        <div
          className="pos-v2-sales-home__sale-modal"
          role="dialog"
          aria-modal="true"
          aria-label="Venta finalizada"
        >
          <div className="pos-v2-sales-home__sale-modal-card">
            <h3>✅ Venta finalizada</h3>
            <p>
              Folio: <strong>{completedSale.folio}</strong>
            </p>
            <p>
              Mesa: <strong>{completedSale.table}</strong>
            </p>
            <p>
              Método: <strong>{completedSale.paymentMethodLabel}</strong>
            </p>
            <p>
              Cliente:{" "}
              <strong>{completedSale.customerName ?? "General"}</strong>
            </p>
            <p>
              Total: <strong>{posMoneyFormatter.format(completedSale.total)}</strong>
            </p>

            {ticketShareMessage ? <p role="status">{ticketShareMessage}</p> : null}
            <div className="pos-v2-sales-home__sale-modal-actions">
              <button
                type="button"
                onClick={() => handlePrintSaleTicket(completedSale)}
              >
                Imprimir ticket
              </button>
              <button type="button" onClick={() => void handleShareSaleTicket(completedSale)}>
                Compartir ticket
              </button>
              <button
                type="button"
                className="is-secondary"
                onClick={() => setCompletedSale(null)}
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </PosV2Shell>
  );
};
