import {isCatalogBusinessId} from "./catalogBranchContext";
import {LoadingSkeleton} from "../../../../core/ui/LoadingSkeleton";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { FiMessageCircle, FiSearch, FiShoppingCart, FiSliders, FiX } from "react-icons/fi";
import { getPosApiBaseUrl } from "../../../pos/shared/config/posEnv";
import {
  CatalogStorefrontApi,
  CatalogVisitLimitReachedError,
  StorefrontCategory,
  StorefrontProductExtra,
  StorefrontVariant,
} from "../api/CatalogStorefrontApi";
import { CatalogStorefrontExperiencePage } from "../pages/CatalogStorefrontExperiencePage";
import { CatalogStorefrontService } from "../services/CatalogStorefrontService";
import { StorefrontBusiness, StorefrontCartItem, StorefrontProduct } from "../model/CatalogStorefrontModels";
import { StorefrontProductGrid } from "./StorefrontProductGrid";
import { VariantSelectionModalV2 } from "./VariantSelectionModalV2";
import { formatCatalogTotal, getEffectiveCatalogPrice, normalizeWholesalePriceTiers } from "./catalogPrice";
import { CatalogSocialFooter } from "./CatalogSocialFooter";
import "./CatalogStorefrontPage.css";
import { useCatalogThemeSync } from "./useCatalogThemeSync";
import { buildCatalogPath, getCatalogCartKey, persistCatalogBranchContext } from "./catalogBranchContext";

const money = (value: number) =>
  new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN", maximumFractionDigits: 2 }).format(value);
const DEFAULT_PRICE_MAX_BOUND = 999;
const ALL_PRODUCTS_SEARCH_DEBOUNCE_MS = 450;

const buildAbsoluteCatalogUrl = (value?: string | null): string => {
  const fallback = typeof window !== "undefined" ? `${window.location.origin}/ravekh.png` : "/ravekh.png";
  const normalized = String(value ?? "").trim();
  if (!normalized) return fallback;

  if (typeof window === "undefined") return normalized;

  return /^https?:\/\//i.test(normalized)
    ? normalized
    : new URL(normalized.startsWith("/") ? normalized : `/${normalized}`, window.location.origin).toString();
};

const SkeletonGrid = () => (
  <div className="catalog-v2-grid" aria-hidden="true">
    {Array.from({ length: 8 }).map((_, index) => (
      <article key={index} className="catalog-v2-grid__skeleton" />
    ))}
  </div>
);

const isCatalogDebugEnabled = () => {
  if (typeof window === "undefined") return false;
  return window.localStorage.getItem("catalog-v2-debug") === "1" || new URLSearchParams(window.location.search).get("catalogDebug") === "1";
};

const logCatalogDebug = (scope: string, payload: Record<string, unknown>) => {
  if (!isCatalogDebugEnabled()) return;
  console.info(`[catalog-v2][${scope}]`, payload);
};

const normalizePlan = (plan?: string | null) => String(plan ?? "").trim().toUpperCase();

const isOfflinePlan = (plan?: string | null): boolean => normalizePlan(plan) === "OFFLINE";

const isCatalogFeatureDisabled = (catalogFeature?: number | null): boolean => catalogFeature === 0;

const isPaidPlan = (plan?: string | null): boolean => {
  const normalized = normalizePlan(plan);
  if (!normalized || normalized === "OFFLINE") return false;
  return normalized !== "GRATUITO" && normalized !== "PRUEBA";
};

const buildWhatsAppUrl = (phone?: string | null) => {
  const digits = String(phone ?? "").replace(/\D/g, "");
  if (!digits) return null;

  return `https://wa.me/${digits}`;
};

export const CatalogStorefrontPage = () => {
  useCatalogThemeSync();
  const navigate = useNavigate();
  const location = useLocation();
  const params = useParams<{ businessId?: string; Id?: string; branchSlug?: string; categoryId?: string }>();
  const businessId = params.businessId ?? params.Id ?? "";
  const branchSlug = params.branchSlug?.trim() || null;
  const routedCategoryId = useMemo(() => {
    const categoryId = Number(params.categoryId);
    return Number.isInteger(categoryId) && categoryId > 0 ? categoryId : null;
  }, [params.categoryId]);
  const [store, setStore] = useState<StorefrontBusiness | null>(null);
  const [planLimit, setPlanLimit] = useState<string | undefined>(undefined);
  const [businessContextLoaded, setBusinessContextLoaded] = useState(false);
  const [categories, setCategories] = useState<StorefrontCategory[]>([]);
  const [selectedCategoryIds, setSelectedCategoryIds] = useState<number[]>([]);
  const [categorySearch, setCategorySearch] = useState("");
  const [products, setProducts] = useState<StorefrontProduct[]>([]);
  const [globalSearchProducts, setGlobalSearchProducts] = useState<StorefrontProduct[]>([]);
  const [searchingGlobalCatalog, setSearchingGlobalCatalog] = useState(false);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(() => Math.max(1, Number(new URLSearchParams(location.search).get("page")) || 1));
  const [totalPages, setTotalPages] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [cart, setCart] = useState<StorefrontCartItem[]>([]);
  const [search, setSearch] = useState("");
  const [toast, setToast] = useState<string | null>(null);
  const [showFilters, setShowFilters] = useState(false);
  const [sortMode, setSortMode] = useState<"none" | "asc" | "desc">("none");
  const minBound = 0;
  const [priceCeiling, setPriceCeiling] = useState(DEFAULT_PRICE_MAX_BOUND);
  const [priceMin, setPriceMin] = useState(minBound);
  const [priceMax, setPriceMax] = useState(DEFAULT_PRICE_MAX_BOUND);
  const [variantModalOpen, setVariantModalOpen] = useState(false);
  const [variantProduct, setVariantProduct] = useState<StorefrontProduct | null>(null);
  const [variantOptions, setVariantOptions] = useState<StorefrontVariant[]>([]);
  const [colorOptions, setColorOptions] = useState<StorefrontProductExtra[]>([]);
  const [sizeOptions, setSizeOptions] = useState<StorefrontProductExtra[]>([]);
  const [cartReady, setCartReady] = useState(false);
  const [visitLimitReached, setVisitLimitReached] = useState(false);
  const businessContextRequestRef = useRef(0);
  const catalogSearchRequestRef = useRef(0);
  const restoredProductRef = useRef<number | null>(null);
  const catalogTitle = store?.name ? `${store.name} | Catálogo digital` : "Catálogo digital | Ravekh";
  const catalogDescription = store?.name
    ? `Explora productos y realiza pedidos en el catálogo digital de ${store.name}.`
    : "Explora productos, revisa detalles y realiza pedidos desde el catálogo digital de Ravekh.";
  const catalogUrl = typeof window !== "undefined" ? `${window.location.origin}${window.location.pathname}` : `/v2/catalogo/${businessId}`;
  const catalogImage = buildAbsoluteCatalogUrl(store?.logo);
  const activeCategoryIds = useMemo(
    () => selectedCategoryIds.length > 0
      ? selectedCategoryIds
      : routedCategoryId != null ? [routedCategoryId] : [],
    [routedCategoryId, selectedCategoryIds],
  );

  const pageLogic = useMemo(() => {
    const repository = new CatalogStorefrontApi(getPosApiBaseUrl(), branchSlug, businessId);
    const service = new CatalogStorefrontService(repository);
    return new CatalogStorefrontExperiencePage(service);
  }, [branchSlug, businessId]);
  const catalogUnavailable = useMemo(
    () =>
      visitLimitReached ||
      isOfflinePlan(store?.plan) ||
      isCatalogFeatureDisabled(store?.catalogFeature),
    [store?.catalogFeature, store?.plan, visitLimitReached],
  );
  const whatsappUrl = useMemo(() => buildWhatsAppUrl(store?.phone), [store?.phone]);

  useEffect(() => {
    setPage(Math.max(1, Number(new URLSearchParams(window.location.search).get("page")) || 1));
    setSelectedCategoryIds([]);
    setPriceMin(minBound);
    setPriceMax(DEFAULT_PRICE_MAX_BOUND);
    setPriceCeiling(DEFAULT_PRICE_MAX_BOUND);
    setVisitLimitReached(false);
  }, [businessId, branchSlug]);

  useEffect(() => {
    setPage(Math.max(1, Number(new URLSearchParams(location.search).get("page")) || 1));
  }, [location.search, routedCategoryId]);

  useEffect(() => {
    const productId = Number((location.state as { restoreProductId?: number } | null)?.restoreProductId);
    if (loading || !productId || restoredProductRef.current === productId) return;
    restoredProductRef.current = productId;
    document.getElementById(`catalog-product-${productId}`)?.scrollIntoView({ block: "center" });
  }, [loading, location.state, products]);

  useEffect(() => {
    const highestPrice = products.reduce((maxValue, product) => {
      const productPrice = getEffectiveCatalogPrice(product.price, product.promotionPrice) ?? 0;
      return Math.max(maxValue, productPrice);
    }, 0);
    const nextCeiling = Math.max(DEFAULT_PRICE_MAX_BOUND, Math.ceil(highestPrice));
    setPriceCeiling(nextCeiling);
    setPriceMax((current) => (current >= priceCeiling || current === DEFAULT_PRICE_MAX_BOUND ? nextCeiling : current));
  }, [priceCeiling, products]);

  useEffect(() => {
    if (!businessId) return;

    let cancelled = false;

    pageLogic.registerVisit(businessId, "always").catch((cause) => {
      if (cancelled) return;

      if (cause instanceof CatalogVisitLimitReachedError) {
        setVisitLimitReached(true);
        setProducts([]);
        setGlobalSearchProducts([]);
        setTotalPages(1);
        setError(null);
        setLoading(false);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [businessId, pageLogic]);

  useEffect(() => {
    businessContextRequestRef.current += 1;

    const run = async () => {
      if (!isCatalogBusinessId(businessId)) {
        setError("No encontramos el negocio solicitado.");
        setLoading(false);
        return;
      }

      const requestId = businessContextRequestRef.current;

      try {
        const [business, categoriesResponse] = await pageLogic.loadBusinessContext(businessId);

        if (requestId !== businessContextRequestRef.current) return;

        logCatalogDebug("business-context:resolved", {
          businessId,
          requestId,
          hasBusiness: Boolean(business),
          plan: business?.plan ?? null,
          categoriesCount: categoriesResponse.length,
        });

        setStore(business);
        setCategories(categoriesResponse);
        setPlanLimit(business?.plan?.trim() || undefined);
        window.localStorage.setItem("catalog-v2-store-name", business?.name ?? "Catálogo");
        persistCatalogBranchContext({
          businessId,
          branchId: business?.branch?.id ?? null,
          branchSlug: business?.branch?.isMain ? null : (business?.branch?.slug || branchSlug),
          branchName: business?.branch?.name ?? null,
          isMain: business?.branch?.isMain ?? branchSlug == null,
          phone: business?.phone ?? null,
        });
      } catch {
        if (requestId !== businessContextRequestRef.current) return;
        setError("No fue posible cargar la información del negocio.");
      } finally {
        if (requestId !== businessContextRequestRef.current) return;
        setBusinessContextLoaded(true);
      }
    };

    void run();
  }, [businessId, pageLogic]);

  useEffect(() => {
    if (!businessContextLoaded || !businessId) return;

    if (catalogUnavailable) {
      setProducts([]);
      setGlobalSearchProducts([]);
      setTotalPages(1);
      setError(null);
      setLoading(false);
      return;
    }

    let cancelled = false;

    const run = async () => {
      setLoading(true);
      setError(null);
      try {
        logCatalogDebug("products:load:start", { businessId, page, categoryIds: activeCategoryIds, planLimit: planLimit ?? null });
        const productsPage = activeCategoryIds.length > 1
          ? {
              products: (await pageLogic.loadAllProducts(businessId, null, planLimit))
                .filter((product) => product.categoryId != null && activeCategoryIds.includes(product.categoryId)),
              pagination: { currentPage: 1, totalPages: 1, hasNext: false, hasPrev: false },
            }
          : await pageLogic.loadProducts(businessId, page, activeCategoryIds[0] ?? null, planLimit);
        if (cancelled) return;
        setProducts(productsPage.products);
        setTotalPages(productsPage.pagination.totalPages);
        logCatalogDebug("products:load:success", {
          businessId,
          page,
          categoryIds: activeCategoryIds,
          planLimit: planLimit ?? null,
          productCount: productsPage.products.length,
          totalPages: productsPage.pagination.totalPages,
        });
      } catch {
        if (cancelled) return;
        setError("No fue posible cargar el catálogo digital.");
        logCatalogDebug("products:load:error", { businessId, page, categoryIds: activeCategoryIds, planLimit: planLimit ?? null });
      } finally {
        if (cancelled) return;
        setLoading(false);
      }
    };

    void run();

    return () => {
      cancelled = true;
    };
  }, [activeCategoryIds, businessContextLoaded, businessId, page, pageLogic, planLimit, catalogUnavailable]);

  useEffect(() => {
    if (!businessId) return;
    setCartReady(false);
    const saved = window.localStorage.getItem(getCatalogCartKey(businessId, branchSlug));
    if (!saved) {
      setCart([]);
      setCartReady(true);
      return;
    }
    try {
      const parsed = JSON.parse(saved) as StorefrontCartItem[];
      if (Array.isArray(parsed)) setCart(parsed);
      else setCart([]);
    } catch {
      setCart([]);
    } finally {
      setCartReady(true);
    }
  }, [businessId, branchSlug]);

  useEffect(() => {
    if (!businessId || !cartReady) return;
    window.localStorage.setItem(getCatalogCartKey(businessId, branchSlug), JSON.stringify(cart));
  }, [businessId, branchSlug, cart, cartReady]);

  useEffect(() => {
    if (!toast) return;
    const timeoutId = window.setTimeout(() => setToast(null), 1600);
    return () => window.clearTimeout(timeoutId);
  }, [toast]);

  const addToCart = async (product: StorefrontProduct) => {
    const [variants, extras] = await Promise.all([pageLogic.loadVariants(product.id), pageLogic.loadExtras(product.id)]);
    if (variants.length > 0 || extras.colors.length > 0 || extras.sizes.length > 0) {
      setVariantProduct(product);
      setVariantOptions(variants);
      setColorOptions(extras.colors);
      setSizeOptions(extras.sizes);
      setVariantModalOpen(true);
      return;
    }

    setCart((current) => {
      const existing = current.find((item) => item.productId === product.id);
      if (existing) {
        return current.map((item) =>
          item.productId === product.id ? { ...item, quantity: item.quantity + 1 } : item,
        );
      }
      return [...current, {
        productId: product.id,
        name: product.name,
        price: product.price,
        promotionPrice: product.promotionPrice,
        wholesalePrice: product.wholesalePrice,
        wholesaleMinQuantity: product.wholesaleMinQuantity,
        wholesalePrices: normalizeWholesalePriceTiers(
          product.wholesalePrices,
          product.wholesalePrice,
          product.wholesaleMinQuantity,
        ),
        quantity: 1,
        image: product.image,
      }];
    });
    setToast("Producto agregado al carrito");
  };

  const removeFromCart = (product: StorefrontProduct) => {
    setCart((current) => current.filter((item) => item.productId !== product.id));
    setToast("Producto eliminado del carrito");
  };

  const decrementFromCart = (product: StorefrontProduct) => {
    setCart((current) =>
      current
        .map((item) => (item.productId === product.id ? { ...item, quantity: Math.max(0, item.quantity - 1) } : item))
        .filter((item) => item.quantity > 0),
    );
  };

  const setProductQuantity = (product: StorefrontProduct, quantity: number) => {
    const safeQuantity = Math.max(1, Math.min(999, quantity));
    setCart((current) =>
      current.map((item) => (item.productId === product.id ? { ...item, quantity: safeQuantity } : item)),
    );
  };

  const cartQuantityMap = useMemo(
    () =>
      cart.reduce<Record<number, number>>((acc, item) => {
        acc[item.productId] = (acc[item.productId] ?? 0) + item.quantity;
        return acc;
      }, {}),
    [cart],
  );

  const totalItems = cart.reduce((sum, item) => sum + item.quantity, 0);
  const totalLabel = formatCatalogTotal(cart, money);
  const normalizedSearch = search.trim().toLowerCase();
  const paidPlanEnabled = useMemo(() => isPaidPlan(store?.plan), [store?.plan]);
  const useGlobalSearch = normalizedSearch.length >= 2 && paidPlanEnabled;

  useEffect(() => {
    if (!businessContextLoaded || !businessId) return;
    if (!useGlobalSearch) {
      setGlobalSearchProducts([]);
      setSearchingGlobalCatalog(false);
      return;
    }

    let cancelled = false;
    const requestId = catalogSearchRequestRef.current + 1;
    catalogSearchRequestRef.current = requestId;

    const timeout = window.setTimeout(() => {
      setSearchingGlobalCatalog(true);
      pageLogic
        .loadAllProducts(businessId, null, planLimit)
        .then((rows) => {
          if (cancelled || requestId != catalogSearchRequestRef.current) return;
          setGlobalSearchProducts(rows);
        })
        .catch(() => {
          if (cancelled || requestId != catalogSearchRequestRef.current) return;
          setGlobalSearchProducts([]);
        })
        .finally(() => {
          if (cancelled || requestId != catalogSearchRequestRef.current) return;
          setSearchingGlobalCatalog(false);
        });
    }, ALL_PRODUCTS_SEARCH_DEBOUNCE_MS);

    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
    };
  }, [businessContextLoaded, businessId, pageLogic, planLimit, useGlobalSearch]);

  const filteredProducts = useMemo(() => {
    const source = useGlobalSearch ? globalSearchProducts : products;
    const publishable = source.filter((product) =>
      (product.available ?? true) &&
      (product.forSale ?? true) &&
      (product.showInStore ?? true) &&
      (activeCategoryIds.length === 0 || (product.categoryId != null && activeCategoryIds.includes(product.categoryId))),
    );
    const base = normalizedSearch.length === 0
      ? publishable
      : publishable.filter((product) => `${product.name} ${product.description}`.toLowerCase().includes(normalizedSearch));

    const inRange = base.filter((product) => {
      const price = getEffectiveCatalogPrice(product.price, product.promotionPrice);
      return !price || (price >= priceMin && price <= priceMax);
    });

    if (sortMode === "none") return inRange;

    return [...inRange].sort((a, b) => {
      const aPrice = getEffectiveCatalogPrice(a.price, a.promotionPrice) ?? Number.POSITIVE_INFINITY;
      const bPrice = getEffectiveCatalogPrice(b.price, b.promotionPrice) ?? Number.POSITIVE_INFINITY;
      return sortMode === "asc" ? aPrice - bPrice : bPrice - aPrice;
    });
  }, [activeCategoryIds, globalSearchProducts, normalizedSearch, priceMax, priceMin, products, sortMode, useGlobalSearch]);

  const handleQuickView = async (product: StorefrontProduct) => {
    const [variants, extras] = await Promise.all([pageLogic.loadVariants(product.id), pageLogic.loadExtras(product.id)]);
    if (!variants.length && !extras.colors.length && !extras.sizes.length) return;
    setVariantProduct(product);
    setVariantOptions(variants);
    setColorOptions(extras.colors);
    setSizeOptions(extras.sizes);
    setVariantModalOpen(true);
  };

  const addVariantToCart = ({ variant, color, size, quantity, buyNow }: { variant: StorefrontVariant | null; color: StorefrontProductExtra | null; size: StorefrontProductExtra | null; quantity: number; buyNow: boolean }) => {
    if (!variantProduct) return;
    const hasVariants = variantOptions.length > 0;
    const isBaseProduct = !hasVariants || variant == null;
    const cartKey = [variantProduct.id, variant?.id ?? "base", color?.id ?? "nc", size?.id ?? "ns"].join("-");
    const productIdToStore = variantProduct.id;
    const selectedPrice = isBaseProduct ? variantProduct.price : variant.price;
    const selectedPromotionPrice = isBaseProduct ? variantProduct.promotionPrice : variant.promotionPrice;
    const productWholesalePrices = normalizeWholesalePriceTiers(
      variantProduct.wholesalePrices,
      variantProduct.wholesalePrice,
      variantProduct.wholesaleMinQuantity,
    );
    const variantWholesalePrices = isBaseProduct
      ? []
      : normalizeWholesalePriceTiers(
          variant.wholesalePrices,
          variant.wholesalePrice,
          variant.wholesaleMinQuantity,
        );
    const selectedWholesalePrices = !isBaseProduct
      ? variantWholesalePrices
      : productWholesalePrices;
    const firstSelectedWholesalePrice = selectedWholesalePrices[0] ?? null;
    const selectedWholesalePrice = firstSelectedWholesalePrice?.price ?? null;
    const selectedWholesaleMinQuantity = firstSelectedWholesalePrice?.minQuantity ?? null;
    const selectedCost = variant?.costPerItem ?? undefined;
    const selectedName = [
      isBaseProduct ? variantProduct.name : `${variantProduct.name} · ${variant.description}`,
      color?.description ? `Color: ${color.description}` : "",
      size?.description ? `Talla: ${size.description}` : "",
    ].filter(Boolean).join(" · ");

    const existing = cart.find((item) => (item.cartKey ?? String(item.productId)) === cartKey);
    const nextCart = existing
      ? cart.map((item) =>
        (item.cartKey ?? String(item.productId)) === cartKey ? { ...item, quantity: item.quantity + quantity } : item,
      )
      : [
        ...cart,
        {
          cartKey,
          productId: productIdToStore,
          variantId: variant?.id,
          colorId: color?.id,
          sizeId: size?.id,
          colorName: color?.description,
          sizeName: size?.description,
          name: selectedName,
          price: selectedPrice,
          promotionPrice: selectedPromotionPrice,
          wholesalePrice: selectedWholesalePrice,
          wholesaleMinQuantity: selectedWholesaleMinQuantity,
          wholesalePrices: selectedWholesalePrices,
          cost: selectedCost,
          quantity,
          image: variantProduct.image,
        },
      ];

    setCart(nextCart);
    if (businessId) {
      window.localStorage.setItem(getCatalogCartKey(businessId, branchSlug), JSON.stringify(nextCart));
    }

    setVariantModalOpen(false);
    setVariantProduct(null);
    setVariantOptions([]);
    setColorOptions([]);
    setSizeOptions([]);
    setToast("Variante agregada al carrito");

    if (buyNow) {
      navigate("/catalogo/pedido");
    }
  };

  const productsWithImage = useMemo(
    () => filteredProducts.filter((product) => Boolean(product.image && product.image.trim().length > 0)),
    [filteredProducts],
  );
  const handleFilterCategory = (categoryId: number | null) => {
    setSelectedCategoryIds((current) => categoryId == null
      ? []
      : current.includes(categoryId)
        ? current.filter((id) => id !== categoryId)
        : [...current, categoryId]);
    setPage(1);
    navigate({ search: "" }, { replace: true });
  };
  const handleCategoryRouteChange = () => {
    setSelectedCategoryIds([]);
    setPage(1);
  };

  const changePage = (nextPage: number) => {
    const safePage = Math.min(totalPages, Math.max(1, nextPage));
    setPage(safePage);
    navigate({ search: safePage > 1 ? `?page=${safePage}` : "" }, { replace: true });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const brandingPlan = normalizePlan(store?.plan);
  const branding = ["PRO", "MAX"].includes(brandingPlan)
    ? "discreet"
    : brandingPlan === "START" ? "visible" : "high";

  return (
    <main className="catalog-v2">
      <Helmet>
        <title>{catalogTitle}</title>
        <meta name="description" content={catalogDescription} />
        <link rel="canonical" href={catalogUrl} />
        <meta property="og:type" content="website" />
        <meta property="og:site_name" content={store?.name || "Ravekh"} />
        <meta property="og:title" content={catalogTitle} />
        <meta property="og:description" content={catalogDescription} />
        <meta property="og:url" content={catalogUrl} />
        <meta property="og:image" content={catalogImage} />
        <meta property="og:image:secure_url" content={catalogImage} />
        <meta property="og:image:alt" content={store?.name ? `Logo de ${store.name}` : "Ravekh"} />
        <meta property="og:locale" content="es_MX" />
        <meta name="twitter:card" content="summary" />
        <meta name="twitter:title" content={catalogTitle} />
        <meta name="twitter:description" content={catalogDescription} />
        <meta name="twitter:image" content={catalogImage} />
      </Helmet>
      <header className="catalog-v2__header">
        <div className="catalog-v2__brand">
          <span className="catalog-v2__logo-sphere" aria-hidden={!store?.logo}>
            {store?.logo ? (
              <img src={store.logo} alt={`Logo de ${store.name || "catálogo"}`} />
            ) : (
              <span>{(store?.name || "Catálogo digital").trim().charAt(0).toUpperCase()}</span>
            )}
          </span>
          <div className="catalog-v2__brand-copy">
            <h1>{store?.name || "Catálogo digital"}</h1>
            {store?.branch?.name ? (
              <p className="catalog-v2__branch-name">{store.branch.name}</p>
            ) : null}
          </div>
        </div>
        <div className="catalog-v2__header-actions">
          {!catalogUnavailable ? (
          <Link to="/catalogo/pedido" className="catalog-v2__cart-link" aria-label="Ver carrito">
            <FiShoppingCart />
            {totalItems > 0 ? <span>{totalItems}</span> : null}
          </Link>
          ) : null}
        </div>
      </header>
      {store && branding !== "discreet" && (
        <p className={`catalog-v2__ravekh-credit catalog-v2__ravekh-credit--${branding}`}>
          Catálogo creado con <Link to="/">RAVEKH</Link>
        </p>
      )}



      {catalogUnavailable ? (
        <>
          <section className="catalog-v2__offline" aria-live="polite">
            <div>
              <p className="catalog-v2__offline-eyebrow">Catálogo no disponible</p>
              <h2>Este catálogo no esta disponible, por favor contacta al dueño del negocio</h2>
            </div>
            {whatsappUrl ? (
              <a className="catalog-v2__offline-whatsapp" href={whatsappUrl} target="_blank" rel="noopener noreferrer">
                <FiMessageCircle />
                Contactar por WhatsApp
              </a>
            ) : (
              <button className="catalog-v2__offline-whatsapp" type="button" disabled>
                <FiMessageCircle />
                WhatsApp no disponible
              </button>
            )}
          </section>

          <CatalogSocialFooter businessId={businessId} />
        </>
      ) : (
        <>
      <section className="catalog-v2__search flex gap-2" aria-label="Búsqueda de productos">
        <div className="relative flex-1">
          <input autoCorrect="on" spellCheck={true}
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Busca un producto"
            aria-label="Buscar producto"
            className="w-full min-h-[46px] rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] px-4 pr-10 text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:ring-2 focus:ring-[var(--text-primary)]/20"
          />
          <FiSearch className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] text-xl" />
        </div>
        <button
          type="button"
          className="grid h-[46px] w-[46px] place-items-center rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-primary)]"
          onClick={() => setShowFilters(true)}
          aria-label="Abrir filtros"
        >
          <FiSliders />
        </button>
      </section>

      <section className="catalog-v2__categories flex gap-3 overflow-x-auto py-1" aria-label="Categorías de catálogo">
        <Link
          to={buildCatalogPath(businessId, branchSlug)}
          onClick={handleCategoryRouteChange}
          className={`whitespace-nowrap border-b-2 bg-transparent pb-1 text-sm ${routedCategoryId === null
            ? "border-[var(--text-primary)] text-[var(--text-primary)] font-semibold"
            : "border-transparent text-[var(--text-muted)]"
            }`}
          aria-current={routedCategoryId === null ? "page" : undefined}
        >
          Todo
        </Link>
        {categories.map((category) => (
          <Link
            key={category.id}
            to={`${buildCatalogPath(businessId, branchSlug)}/categoria/${category.id}`}
            onClick={handleCategoryRouteChange}
            className={`whitespace-nowrap border-b-2 bg-transparent pb-1 text-sm ${routedCategoryId === category.id
              ? "border-[var(--text-primary)] text-[var(--text-primary)] font-semibold"
              : "border-transparent text-[var(--text-muted)]"
              }`}
            aria-current={routedCategoryId === category.id ? "page" : undefined}
          >
            {category.name}
          </Link>
        ))}
      </section>

      {error ? <p className="catalog-v2__error">{error}</p> : null}
      {toast ? <p className="catalog-v2__toast">{toast}</p> : null}
      {!loading && searchingGlobalCatalog ? <p className="catalog-v2__toast"><LoadingSkeleton variant="inline" label="Buscando en todo el catálogo…" /></p> : null}
      {!loading && normalizedSearch.length >= 2 && !paidPlanEnabled ? (
        <p className="catalog-v2__empty">La búsqueda global está disponible para planes de paga.</p>
      ) : null}

      <section aria-label="Productos del catálogo">
        {loading ? (
          <SkeletonGrid />
        ) : (
          <StorefrontProductGrid
            products={productsWithImage}
            onAdd={addToCart}
            onRemove={removeFromCart}
            onDecrement={decrementFromCart}
            onSetQuantity={setProductQuantity}
            onQuickView={handleQuickView}
            existingQuantities={cartQuantityMap}
            formatPrice={money}
            phone={store?.phone ?? null}
            page={page}
          />
        )}
        {!loading && productsWithImage.length === 0 ? (
          <p className="catalog-v2__empty">No encontramos productos con ese filtro.</p>
        ) : null}
      </section>

      {!loading && !useGlobalSearch && totalPages > 1 ? (
        <nav
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-2"
          aria-label="Paginación de catálogo"
        >
          <button
            type="button"
            className="min-h-9 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 text-sm font-semibold text-[var(--text-primary)] disabled:opacity-45"
            onClick={() => changePage(page - 1)}
            disabled={page === 1}
          >
            Anterior
          </button>
          <div className="flex flex-wrap items-center justify-center gap-1.5">
            {Array.from({ length: totalPages }, (_, index) => index + 1).map((pageNumber) => (
              <button
                key={pageNumber}
                type="button"
                className={`grid h-9 min-w-9 place-items-center rounded-lg border px-2 text-sm font-semibold ${pageNumber === page ? "border-[var(--text-primary)] bg-[var(--text-primary)] text-[var(--bg-surface)]" : "border-[var(--border-default)] bg-[var(--bg-subtle)] text-[var(--text-primary)]"}`}
                onClick={() => changePage(pageNumber)}
                aria-current={pageNumber === page ? "page" : undefined}
                aria-label={`Página ${pageNumber}`}
              >
                {pageNumber}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="min-h-9 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 text-sm font-semibold text-[var(--text-primary)] disabled:opacity-45"
            onClick={() => changePage(page + 1)}
            disabled={page === totalPages}
          >
            Siguiente
          </button>
        </nav>
      ) : null}


      <CatalogSocialFooter businessId={businessId} />
        </>
      )}

      {!catalogUnavailable && showFilters ? (
        <div className="fixed inset-0 z-40 grid bg-black/55">
          <aside className="catalog-v2__filters ml-auto grid h-full w-full max-w-[390px] content-start gap-4 overflow-y-auto border-l border-[var(--border-default)] bg-[var(--bg-surface)] p-4 text-[var(--text-primary)] sm:max-w-[420px] max-sm:mt-auto max-sm:h-auto max-sm:max-w-full max-sm:rounded-t-2xl max-sm:border-l-0 max-sm:border-t">
            <button
              type="button"
              className="grid h-9 w-9 place-items-center rounded-full text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
              onClick={() => setShowFilters(false)}
              aria-label="Cerrar filtros"
            >
              <FiX />
            </button>
            <h3 className="text-3xl font-bold leading-none">Filtros</h3>
            <details className="group rounded-2xl border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 font-bold">
                <span>Categorías</span>
                <span className="rounded-full bg-[var(--bg-surface)] px-2 py-1 text-xs text-[var(--text-secondary)]">
                  {selectedCategoryIds.length ? `${selectedCategoryIds.length} seleccionadas` : "Todas"}
                </span>
              </summary>
              <div className="mt-3 grid gap-2 border-t border-[var(--border-default)] pt-3">
                {categories.length > 6 ? (
                  <input autoCorrect="on" spellCheck={true}
                    type="search"
                    value={categorySearch}
                    onChange={(event) => setCategorySearch(event.target.value)}
                    placeholder="Buscar categoría"
                    className="h-10 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm outline-none"
                  />
                ) : null}
                <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
                  <input type="checkbox" checked={selectedCategoryIds.length === 0} onChange={() => handleFilterCategory(null)} className="h-4 w-4 accent-[var(--text-primary)]" />
                  Todas las categorías
                </label>
                <div className="grid max-h-44 gap-1 overflow-y-auto pr-1 sm:grid-cols-2">
                  {categories
                    .filter((category) => category.name.toLowerCase().includes(categorySearch.trim().toLowerCase()))
                    .map((category) => (
                      <label key={category.id} className="flex min-w-0 cursor-pointer items-center gap-2 rounded-lg px-1 py-1.5 text-sm hover:bg-[var(--bg-surface)]">
                        <input type="checkbox" checked={selectedCategoryIds.includes(category.id)} onChange={() => handleFilterCategory(category.id)} className="h-4 w-4 shrink-0 accent-[var(--text-primary)]" />
                        <span className="truncate">{category.name}</span>
                      </label>
                    ))}
                </div>
              </div>
            </details>
            <label className="grid grid-cols-[1fr_auto] items-center gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2">
              <span className="text-sm font-medium text-[var(--text-secondary)]">Precio de menor a mayor</span>
              <input type="checkbox" checked={sortMode === "asc"} onChange={() => setSortMode((value) => value === "asc" ? "none" : "asc")} className="h-5 w-5 shrink-0 rounded accent-[var(--text-primary)]" />
            </label>
            <label className="grid grid-cols-[1fr_auto] items-center gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2">
              <span className="text-sm font-medium text-[var(--text-secondary)]">Precio de mayor a menor</span>
              <input type="checkbox" checked={sortMode === "desc"} onChange={() => setSortMode((value) => value === "desc" ? "none" : "desc")} className="h-5 w-5 shrink-0 rounded accent-[var(--text-primary)]" />
            </label>
            <div className="space-y-3 rounded-2xl border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3">
              <p className="text-xl font-bold">Rango de precios</p>
              <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                <span>${minBound}</span>
                <span>${priceCeiling}</span>
              </div>
              <div className="grid grid-cols-2 gap-2 max-sm:grid-cols-1">
                <label className="grid min-w-0 gap-1 text-xs font-medium text-[var(--text-secondary)]">Mínimo
                  <input className="h-11 w-full min-w-0 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] outline-none focus:ring-2 focus:ring-[var(--text-primary)]/20" type="number" value={priceMin} onChange={(e) => setPriceMin(Math.max(minBound, Math.min(Number(e.target.value || minBound), priceMax)))} />
                </label>
                <label className="grid min-w-0 gap-1 text-xs font-medium text-[var(--text-secondary)]">Máximo
                  <input className="h-11 w-full min-w-0 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] outline-none focus:ring-2 focus:ring-[var(--text-primary)]/20" type="number" value={priceMax} onChange={(e) => setPriceMax(Math.min(priceCeiling, Math.max(Number(e.target.value || priceCeiling), priceMin)))} />
                </label>
              </div>
              <input className="w-full accent-[var(--text-primary)]" type="range" min={minBound} max={priceCeiling} value={priceMin} onChange={(e) => setPriceMin(Math.min(Number(e.target.value), priceMax))} aria-label="Precio mínimo" />
              <input className="w-full accent-[var(--text-primary)]" type="range" min={minBound} max={priceCeiling} value={priceMax} onChange={(e) => setPriceMax(Math.max(Number(e.target.value), priceMin))} aria-label="Precio máximo" />
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2 max-sm:grid-cols-1">
              <button className="min-h-11 rounded-full border border-[var(--border-default)] bg-[var(--bg-subtle)] text-sm font-semibold text-[var(--text-primary)]" type="button" onClick={() => { setSortMode("none"); setPriceMin(minBound); setPriceMax(priceCeiling); handleFilterCategory(null); }}>Limpiar</button>
              <button className="min-h-11 rounded-full bg-[var(--text-primary)] text-sm font-semibold text-[var(--text-inverse)]" type="button" onClick={() => setShowFilters(false)}>Aplicar</button>
            </div>
          </aside>
        </div>
      ) : null}

      <VariantSelectionModalV2
        open={variantModalOpen}
        productName={variantProduct?.name ?? "Variantes"}
        productImage={variantProduct?.image}
        productBasePrice={variantProduct?.price}
        productBasePromotionPrice={variantProduct?.promotionPrice}
        productBaseWholesalePrice={variantProduct?.wholesalePrice}
        productBaseWholesaleMinQuantity={variantProduct?.wholesaleMinQuantity}
        productBaseWholesalePrices={variantProduct?.wholesalePrices}
        variants={variantOptions}
        colors={colorOptions}
        sizes={sizeOptions}
        formatPrice={money}
        onClose={() => {
          setVariantModalOpen(false);
          setVariantProduct(null);
          setVariantOptions([]);
          setColorOptions([]);
          setSizeOptions([]);
        }}
        onConfirm={addVariantToCart}
      />

      {!catalogUnavailable && totalItems > 0 ? (
        <Link to="/catalogo/pedido" className="catalog-v2__cart-fab">
          Ver carrito ({totalItems}) · {totalLabel}
        </Link>
      ) : null}
      {store && branding === "discreet" && (
        <p className="catalog-v2__ravekh-credit catalog-v2__ravekh-credit--discreet">
          Catálogo creado con <Link to="/">RAVEKH</Link>
        </p>
      )}
    </main>
  );
};
