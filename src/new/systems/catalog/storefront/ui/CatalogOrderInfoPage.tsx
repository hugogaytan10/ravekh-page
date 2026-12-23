import {SkeletonRows, SkeletonText} from '../../../../core/ui/LayoutSkeleton';
import {LoadingSkeleton} from "../../../../core/ui/LoadingSkeleton";
import { FiChevronDown, FiChevronRight } from "react-icons/fi";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { getPosApiBaseUrl } from "../../../pos/shared/config/posEnv";
import { CatalogStorefrontApi } from "../api/CatalogStorefrontApi";
import { StorefrontCartItem } from "../model/CatalogStorefrontModels";
import {createIdempotencyKey} from "../../../../core/api/FetchHttpClient";
import { CatalogSocialFooter } from "./CatalogSocialFooter";
import { formatCatalogPrice, getApplicableWholesaleTier, getEffectiveCatalogPriceForQuantity, normalizeWholesalePriceTiers } from "./catalogPrice";
import "./CatalogOrderInfoPage.css";
import { useCatalogThemeSync } from "./useCatalogThemeSync";
import { buildCatalogPath, getCatalogCartKey, getPendingStripeCatalogOrderKey, readCatalogBranchContext } from "./catalogBranchContext";
import { getCachedCatalogCheckoutOptions, loadCatalogCheckoutOptions } from "./catalogCheckoutOptions";

type PaymentMethod = "efectivo" | "transferencia" | "tarjeta" | "enlace";
type OpenSection = "contact" | "delivery" | "address" | "payment" | null;

type ShippingOptions = {
  ContactInformation: boolean;
  ShippingMetod: boolean;
  Street: boolean;
  ZipCode: boolean;
  City: boolean;
  State: boolean;
  References: boolean;
  PaymentMetod: boolean;
};

type CatalogOrderPayload = Parameters<CatalogStorefrontApi["createCatalogOrder"]>[0];

type PendingStripeCatalogOrder = {
  businessId: number;
  orderPayload: CatalogOrderPayload;
  sessionId?: string;
  idempotencyKey?: string;
};

const processingStripeOrderKeys = new Set<string>();

type CartItem = StorefrontCartItem;

const defaultShippingOptions: ShippingOptions = {
  ContactInformation: true,
  ShippingMetod: true,
  Street: true,
  ZipCode: true,
  City: true,
  State: true,
  References: true,
  PaymentMetod: true,
};

const toShippingOptions = (payload: any): ShippingOptions => {
  const row = Array.isArray(payload) ? payload[0] : payload;
  if (!row) return defaultShippingOptions;
  return {
    ContactInformation: Number(row.ContactInformation) === 1,
    ShippingMetod: Number(row.ShippingMetod) === 1,
    Street: Number(row.Street) === 1,
    ZipCode: Number(row.ZipCode) === 1,
    City: Number(row.City) === 1,
    State: Number(row.State) === 1,
    References: Number(row.References) === 1,
    PaymentMetod: Number(row.PaymentMetod) === 1,
  };
};

const hasAnyAddressFieldEnabled = (options: ShippingOptions) =>
  options.Street || options.ZipCode || options.City || options.State || options.References;

const money = (value: number) =>
  new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN", maximumFractionDigits: 2 }).format(value);

const resolveCartPricing = (item: CartItem) => {
  const wholesalePrices = normalizeWholesalePriceTiers(
    item.wholesalePrices,
    item.wholesalePrice,
    item.wholesaleMinQuantity,
  );
  const appliedWholesaleTier = getApplicableWholesaleTier(wholesalePrices, item.quantity);
  const unitPrice = getEffectiveCatalogPriceForQuantity(
    item.price,
    item.promotionPrice,
    wholesalePrices,
    item.quantity,
  );
  return { wholesalePrices, appliedWholesaleTier, unitPrice };
};

const buildWhatsAppProductLine = (item: CartItem) => {
  const { unitPrice } = resolveCartPricing(item);
  return `• ${item.name} x${item.quantity} - ${formatCatalogPrice(unitPrice, money)}`;
};

export const CatalogOrderInfoPage = () => {
  useCatalogThemeSync();
  const navigate = useNavigate();
  const branchContext = readCatalogBranchContext();
  const storeName = window.localStorage.getItem("catalog-v2-store-name") || "Catálogo";
  const businessId = Number(branchContext.businessId || 0);
  const api = useMemo(
    () => new CatalogStorefrontApi(getPosApiBaseUrl(), branchContext.branchSlug, businessId),
    [branchContext.branchSlug, businessId],
  );
  const cachedCheckoutOptions = getCachedCatalogCheckoutOptions(businessId);
  const usesSimplifiedCheckout = businessId === 481;

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const normalizedPhone = phone.trim().replace(/[\s().-]/g, "").replace(/^\+/, "");
  const [deliveryMethod, setDeliveryMethod] = useState("domicilio");
  const [street, setStreet] = useState("");
  const [zipCode, setZipCode] = useState("");
  const [city, setCity] = useState("");
  const [state, setState] = useState("");
  const [references, setReferences] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("efectivo");
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const submitInFlightRef = useRef(false);
  const [cardEnabled, setCardEnabled] = useState(
    () => branchContext.isMain && Boolean(cachedCheckoutOptions?.businessConfig?.stripeAccountId && cachedCheckoutOptions.businessConfig.cardPaymentsAvailable),
  );
  const [shippingOptions, setShippingOptions] = useState<ShippingOptions>(
    () => toShippingOptions(cachedCheckoutOptions?.shippingResponse),
  );
  const [checkoutOptionsLoading, setCheckoutOptionsLoading] = useState(!cachedCheckoutOptions);
  const [checkoutOptionsFailed, setCheckoutOptionsFailed] = useState(false);
  const [checkoutAttempt, setCheckoutAttempt] = useState(0);
  const [openSection, setOpenSection] = useState<OpenSection>("contact");
  const [stripeReturnHandled, setStripeReturnHandled] = useState(false);
  const [stripeOrderError, setStripeOrderError] = useState(false);
  const isStripeReturn = new URLSearchParams(window.location.search).get("stripe_checkout") === "success";
  const checkoutOptions = useMemo(
    () => usesSimplifiedCheckout
      ? { ...shippingOptions, ZipCode: false, City: false, State: false }
      : shippingOptions,
    [shippingOptions, usesSimplifiedCheckout],
  );

  const [errors, setErrors] = useState<{
    name?: string;
    email?: string;
    phone?: string;
    deliveryMethod?: string;
    paymentMethod?: string;
    street?: string;
    zipCode?: string;
    city?: string;
    state?: string;
  }>({});

  const fieldRefs = {
    name: useRef<HTMLLabelElement>(null),
    email: useRef<HTMLLabelElement>(null),
    phone: useRef<HTMLLabelElement>(null),
    deliveryMethod: useRef<HTMLLabelElement>(null),
    street: useRef<HTMLLabelElement>(null),
    zipCode: useRef<HTMLLabelElement>(null),
    city: useRef<HTMLLabelElement>(null),
    state: useRef<HTMLLabelElement>(null),
    paymentMethod: useRef<HTMLLabelElement>(null),
  };

  useEffect(() => {
    let cancelled = false;

    const run = async () => {
      setCheckoutOptionsLoading(true);
      setCheckoutOptionsFailed(false);
      if (!businessId) {
        setCheckoutOptionsFailed(true);
        setGeneralError("No encontramos el negocio del pedido.");
        setCheckoutOptionsLoading(false);
        return;
      }

      try {
        const { businessConfig, shippingResponse } =
          await loadCatalogCheckoutOptions(api, businessId);
        if (cancelled) return;

        const cardAvailable = branchContext.isMain && Boolean(businessConfig?.stripeAccountId && businessConfig.cardPaymentsAvailable);
        setCardEnabled(cardAvailable);
        if (!cardAvailable) setPaymentMethod("efectivo");

        setShippingOptions(toShippingOptions(shippingResponse));
      } catch {
        if (!cancelled) {
          setCheckoutOptionsFailed(true);
          setGeneralError("No fue posible cargar las opciones del pedido.");
        }
      } finally {
        if (!cancelled) setCheckoutOptionsLoading(false);
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [api, branchContext.isMain, businessId, checkoutAttempt]);

  useEffect(() => {
    if (!businessId || stripeReturnHandled) return;

    const params = new URLSearchParams(window.location.search);
    const isStripeSuccess = params.get("stripe_checkout") === "success";
    if (!isStripeSuccess) return;

    const stripeSessionId = params.get("session_id") || "";
    const processingKey = `${businessId}:${stripeSessionId}`;
    if (processingStripeOrderKeys.has(processingKey)) return;

    processingStripeOrderKeys.add(processingKey);
    setStripeReturnHandled(true);

    const completeStripeOrder = async () => {
      submitInFlightRef.current = true;
      setSubmitting(true);
      setStripeOrderError(false);
      setGeneralError(null);

      try {
        const pendingOrderKey = getPendingStripeCatalogOrderKey(businessId, branchContext.branchSlug);
        const pendingRaw = window.localStorage.getItem(pendingOrderKey);
        const pending = pendingRaw ? (JSON.parse(pendingRaw) as PendingStripeCatalogOrder) : null;

        if (!pending?.orderPayload || pending.businessId !== businessId) {
          throw new Error("No encontramos la información del pedido pagado con tarjeta.");
        }

        if (!stripeSessionId || pending.sessionId && pending.sessionId !== stripeSessionId) {
          throw new Error("La sesión de pago no corresponde al pedido pendiente.");
        }
        const orderResult = await api.createCatalogOrder(
          {...pending.orderPayload, StripeCheckoutSessionId: stripeSessionId},
          pending.idempotencyKey || `catalog-stripe-${stripeSessionId}`,
        );
        if (!orderResult) {
          throw new Error("No se pudo confirmar o registrar el pedido en el servidor. Inténtalo nuevamente.");
        }

        window.localStorage.removeItem(pendingOrderKey);
        window.localStorage.removeItem(getCatalogCartKey(businessId, branchContext.branchSlug));
        navigate(buildCatalogPath(businessId, branchContext.branchSlug), { replace: true });
      } catch (e: any) {
        setStripeOrderError(true);
        setGeneralError(e?.message || "No se pudo registrar el pedido después del pago.");
      } finally {
        processingStripeOrderKeys.delete(processingKey);
        submitInFlightRef.current = false;
        setSubmitting(false);
      }
    };

    void completeStripeOrder();
  }, [api, branchContext.branchSlug, businessId, navigate, stripeReturnHandled]);

  useEffect(() => {
    if (openSection) return;
    if (checkoutOptions.ContactInformation) return setOpenSection("contact");
    if (checkoutOptions.ShippingMetod) return setOpenSection("delivery");
    if (hasAnyAddressFieldEnabled(checkoutOptions)) return setOpenSection("address");
    if (checkoutOptions.PaymentMetod) return setOpenSection("payment");
  }, [openSection, checkoutOptions]);

  useEffect(() => {
    const order = ["name", "email", "phone", "deliveryMethod", "street", "zipCode", "city", "state", "paymentMethod"] as const;
    const firstKey = order.find((key) => Boolean(errors[key]));
    if (!firstKey) return;
    requestAnimationFrame(() => {
      fieldRefs[firstKey]?.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  }, [errors]);

  const buildAddress = () => {
    if (deliveryMethod !== "domicilio") return "Recoger en tienda";

    const parts: string[] = [];
    if (checkoutOptions.Street && street.trim()) parts.push(`Calle: ${street}`);
    if (checkoutOptions.ZipCode && zipCode.trim()) parts.push(`Código Postal: ${zipCode}`);
    if (checkoutOptions.City && city.trim()) parts.push(`Municipio: ${city}`);
    if (checkoutOptions.State && state.trim()) parts.push(`Estado: ${state}`);
    if (checkoutOptions.References && references.trim()) parts.push(`Referencia: ${references}`);

    return parts.length ? parts.join(", ") : "Entrega a domicilio";
  };

  const validate = () => {
    const nextErrors: typeof errors = {};

    if (checkoutOptions.ContactInformation) {
      if (!name.trim()) nextErrors.name = "El nombre es obligatorio.";
      if (!phone.trim()) {
        nextErrors.phone = "El teléfono es obligatorio.";
      } else if (!/^\d{7,15}$/.test(normalizedPhone)) {
        nextErrors.phone = "El teléfono debe contener entre 7 y 15 dígitos.";
      }
    }

    if (!usesSimplifiedCheckout && email && !/^\S+@\S+\.\S+$/.test(email)) {
      nextErrors.email = "El email no es válido.";
    }

    if (checkoutOptions.ShippingMetod && !deliveryMethod) {
      nextErrors.deliveryMethod = "Selecciona un método de entrega.";
    }

    if (checkoutOptions.PaymentMetod && !paymentMethod) {
      nextErrors.paymentMethod = "Selecciona un método de pago.";
    }

    if (deliveryMethod === "domicilio" && hasAnyAddressFieldEnabled(checkoutOptions)) {
      if (checkoutOptions.Street && !street.trim()) nextErrors.street = "La calle es obligatoria.";
      if (checkoutOptions.ZipCode && !zipCode.trim()) nextErrors.zipCode = "El código postal es obligatorio.";
      if (checkoutOptions.City && !city.trim()) nextErrors.city = "El municipio es obligatorio.";
      if (checkoutOptions.State && !state.trim()) nextErrors.state = "El estado es obligatorio.";
    }

    setErrors(nextErrors);
    if (nextErrors.name || nextErrors.email || nextErrors.phone) {
      setOpenSection("contact");
    } else if (nextErrors.deliveryMethod) {
      setOpenSection("delivery");
    } else if (nextErrors.street || nextErrors.zipCode || nextErrors.city || nextErrors.state) {
      setOpenSection("address");
    } else if (nextErrors.paymentMethod) {
      setOpenSection("payment");
    }

    return Object.keys(nextErrors).length === 0;
  };

  const handleSubmit = async () => {
    if (submitInFlightRef.current || checkoutOptionsLoading || checkoutOptionsFailed || isStripeReturn) return;
    if (!validate()) return;
    submitInFlightRef.current = true;
    setSubmitting(true);
    setGeneralError(null);

    try {
      const raw = window.localStorage.getItem(getCatalogCartKey(businessId, branchContext.branchSlug));
      const cart = raw ? (JSON.parse(raw) as CartItem[]) : [];
      if (!Array.isArray(cart) || !cart.length) throw new Error("Tu carrito está vacío.");
      const storePhone = (branchContext.phone || window.localStorage.getItem("telefono") || "").replace(/\D/g, "");
      if (paymentMethod !== "tarjeta" && !storePhone) {
        throw new Error("No encontramos el teléfono de la tienda para enviar el pedido por WhatsApp.");
      }
      const orderPayload = {
        Order: {
          Name: checkoutOptions.ContactInformation ? name.trim() : "",
          Business_Id: businessId,
          Delivery: deliveryMethod === "domicilio" ? 1 : 0,
          PaymentMethod: checkoutOptions.PaymentMetod ? paymentMethod : "",
          Address: buildAddress(),
          PhoneNumber: checkoutOptions.ContactInformation ? normalizedPhone : "",
        },
        OrderDetails: cart.map((item) => {
          const { unitPrice, appliedWholesaleTier } = resolveCartPricing(item);
          return {
            Quantity: Math.max(1, Number(item.quantity) || 1),
            ...(item.variantId
              ? { Variant_Id: Number(item.variantId) || 0 }
              : { Product_Id: Number(item.productId) || 0 }),
            ...(item.colorId ? { Color_Id: Number(item.colorId) || 0 } : {}),
            ...(item.sizeId ? { Size_Id: Number(item.sizeId) || 0 } : {}),
            ...(unitPrice ? { Price: unitPrice } : {}),
            ...(appliedWholesaleTier?.id ? { WholesalePrice_Id: appliedWholesaleTier.id } : {}),
            ...(item.cost ? { Cost: Number(item.cost) || 0 } : {}),
          };
        }),
      };

      if (paymentMethod === "tarjeta") {
        if (!branchContext.isMain) {
          throw new Error("El pago con tarjeta para esta sucursal se habilitará cuando el pedido de catálogo sea multi-sucursal en el backend.");
        }
        const businessConfig = await api.getBusinessCheckoutConfig(String(businessId));

        if (!businessConfig?.stripeAccountId || !businessConfig.cardPaymentsAvailable) {
          throw new Error("El negocio no tiene pago con tarjeta disponible.");
        }

        const session = await api.createCheckoutSession({
          line_items: cart.map((item) => ({
            price_data: {
              currency: businessConfig.currency.toLowerCase(),
              product_data: { name: item.name },
              unit_amount: Math.round((resolveCartPricing(item).unitPrice ?? 0) * 100),
            },
            quantity: item.quantity,
          })),
          ui_mode: "hosted",
          return_url: `${window.location.origin}/catalogo/pedido-info?stripe_checkout=success&session_id={CHECKOUT_SESSION_ID}`,
          connectedAccountId: businessConfig.stripeAccountId,
          businessId,
          customer_email: email || undefined,
          metadata: {
            deliveryMethod,
            paymentMethod,
            address: buildAddress(),
          },
        });

        if (!session?.sessionId || !session.checkoutUrl) {
          throw new Error(session?.message || "No se pudo iniciar el pago con Stripe.");
        }

        window.localStorage.setItem(
          getPendingStripeCatalogOrderKey(businessId, branchContext.branchSlug),
          JSON.stringify({ businessId, orderPayload, sessionId: session.sessionId, idempotencyKey: `catalog-stripe-${session.sessionId}` } satisfies PendingStripeCatalogOrder),
        );

        window.location.assign(session.checkoutUrl);

        return;
      }

      // El endpoint legacy ordersCatalog todavía descuenta el inventario global de Principal.
      // Por seguridad sólo registramos ahí los pedidos de la sucursal principal. Las sucursales
      // secundarias continúan el pedido por WhatsApp hasta que orders_catalog sea branch-aware.
      if (branchContext.isMain) {
        const attemptKey = getCatalogCartKey(businessId, branchContext.branchSlug) + ":attempt";
        const payloadText = JSON.stringify(orderPayload);
        let attempt: {payload: string; key: string} | null = null;
        try { attempt = JSON.parse(window.localStorage.getItem(attemptKey) || "null"); } catch { /* Old invalid attempt is replaced below. */ }
        if (attempt?.payload !== payloadText || !attempt.key) {
          attempt = {payload: payloadText, key: createIdempotencyKey()};
          window.localStorage.setItem(attemptKey, JSON.stringify(attempt));
        }
        const orderResult = await api.createCatalogOrder(orderPayload, attempt.key);
        if (!orderResult) {
          throw new Error("No se pudo registrar el pedido en el servidor.");
        }
      }

      const lines = cart.map(buildWhatsAppProductLine);
      const message = [
        `Hola ${storeName}, quiero hacer mi pedido:`,
        ...lines,
        "",
        `Cliente: ${name || "No proporcionado"}`,
        `Teléfono: ${phone || "No proporcionado"}`,
        !usesSimplifiedCheckout && email ? `Email: ${email}` : "",
        checkoutOptions.ShippingMetod ? `Entrega: ${deliveryMethod}` : "",
        deliveryMethod === "domicilio" && hasAnyAddressFieldEnabled(checkoutOptions) ? `Dirección: ${buildAddress()}` : "",
        checkoutOptions.PaymentMetod ? `Pago: ${paymentMethod}` : "",
      ]
        .filter(Boolean)
        .join("\n");

      const whatsappUrl = `https://wa.me/${storePhone}?text=${encodeURIComponent(message)}`;
      window.location.href = whatsappUrl;
      window.localStorage.removeItem(getCatalogCartKey(businessId, branchContext.branchSlug));
      window.localStorage.removeItem(getCatalogCartKey(businessId, branchContext.branchSlug) + ":attempt");
      navigate(buildCatalogPath(businessId, branchContext.branchSlug));
    } catch (e: any) {
      setGeneralError(e?.message || "No se pudo preparar el pedido.");
    } finally {
      submitInFlightRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <main className="catalog-v2-order-info">
      <header className="catalog-v2-order-info__header">
        <button type="button" onClick={() => navigate(-1)} aria-label="Volver">←</button>
        <h1>{storeName}</h1>
      </header>

      <section className="catalog-v2-order-info__content">
        <h2>Información del pedido</h2>
        {generalError ? <p className="catalog-v2-order-info__error" role="alert">{generalError}</p> : null}
        {checkoutOptionsFailed && <button type="button" onClick={() => {setGeneralError(null); setCheckoutAttempt(value => value + 1);}}>Reintentar carga de opciones</button>}
        {stripeOrderError && <button type="button" disabled={submitting} onClick={() => {setStripeOrderError(false); setStripeReturnHandled(false);}}>Reintentar registro del pedido</button>}
        {checkoutOptionsLoading ? <SkeletonRows label="Preparando las opciones del pedido…">
            <section className="card open">
              <div className="grid">
                <label>
                  <SkeletonText />
                  <input disabled />
                </label>
                <label>
                  <SkeletonText />
                  <input disabled />
                </label>
                <label className="full">
                  <SkeletonText />
                  <input disabled />
                </label>
              </div>
            </section>
          </SkeletonRows> : null}

        {!checkoutOptionsLoading && checkoutOptions.ContactInformation ? (
          <article className="card open">
            <button type="button" className="card-toggle" onClick={() => setOpenSection((prev) => (prev === "contact" ? null : "contact"))}>
              <h3>Información de contacto</h3>
              {openSection === "contact" ? <FiChevronDown aria-hidden="true" /> : <FiChevronRight aria-hidden="true" />}
            </button>
            <div className={`section-content ${openSection === "contact" ? "open" : ""}`}>
              <div className="grid">
                <label ref={fieldRefs.name}>Nombre completo
                  <input autoCorrect="on" spellCheck={true} value={name} onChange={(e) => setName(e.target.value)} placeholder="Introduce tu nombre" />
                  {errors.name ? <small>{errors.name}</small> : null}
                </label>
                {!usesSimplifiedCheckout ? (
                  <label ref={fieldRefs.email}>Email (opcional)
                    <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Introduce tu email" />
                    {errors.email ? <small>{errors.email}</small> : null}
                  </label>
                ) : null}
                <label className="full" ref={fieldRefs.phone}>Teléfono móvil
                  <input type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Introduce tu teléfono" />
                  {errors.phone ? <small>{errors.phone}</small> : null}
                </label>
              </div>
            </div>
          </article>
        ) : null}

        {!checkoutOptionsLoading && checkoutOptions.ShippingMetod ? (
          <article className="card open">
            <button type="button" className="card-toggle" onClick={() => setOpenSection((prev) => (prev === "delivery" ? null : "delivery"))}>
              <h3>Método de entrega</h3>
              {openSection === "delivery" ? <FiChevronDown aria-hidden="true" /> : <FiChevronRight aria-hidden="true" />}
            </button>
            <div className={`section-content ${openSection === "delivery" ? "open" : ""}`}>
              <div className="grid">
                <label className="full" ref={fieldRefs.deliveryMethod}>
                  <select value={deliveryMethod} onChange={(e) => setDeliveryMethod(e.target.value)}>
                    <option value="domicilio">Entrega a domicilio</option>
                    <option value="recoger">Recoger en tienda</option>
                  </select>
                  {errors.deliveryMethod ? <small>{errors.deliveryMethod}</small> : null}
                </label>
              </div>
            </div>
          </article>
        ) : null}

        {!checkoutOptionsLoading && deliveryMethod === "domicilio" && hasAnyAddressFieldEnabled(checkoutOptions) ? (
          <article className="card open">
            <button type="button" className="card-toggle" onClick={() => setOpenSection((prev) => (prev === "address" ? null : "address"))}>
              <h3>Dirección de entrega</h3>
              {openSection === "address" ? <FiChevronDown aria-hidden="true" /> : <FiChevronRight aria-hidden="true" />}
            </button>
            <div className={`section-content ${openSection === "address" ? "open" : ""}`}>
              <div className="grid">
                {checkoutOptions.Street ? (
                  <label ref={fieldRefs.street}>Calle
                    <input autoCorrect="on" spellCheck={true} value={street} onChange={(e) => setStreet(e.target.value)} placeholder="Introduce tu calle" />
                    {errors.street ? <small>{errors.street}</small> : null}
                  </label>
                ) : null}
                {checkoutOptions.ZipCode ? (
                  <label ref={fieldRefs.zipCode}>Código Postal
                    <input value={zipCode} onChange={(e) => setZipCode(e.target.value)} placeholder="Código Postal" />
                    {errors.zipCode ? <small>{errors.zipCode}</small> : null}
                  </label>
                ) : null}
                {checkoutOptions.City ? (
                  <label ref={fieldRefs.city}>Municipio
                    <input autoCorrect="on" spellCheck={true} value={city} onChange={(e) => setCity(e.target.value)} placeholder="Municipio" />
                    {errors.city ? <small>{errors.city}</small> : null}
                  </label>
                ) : null}
                {checkoutOptions.State ? (
                  <label ref={fieldRefs.state}>Estado
                    <input autoCorrect="on" spellCheck={true} value={state} onChange={(e) => setState(e.target.value)} placeholder="Estado" />
                    {errors.state ? <small>{errors.state}</small> : null}
                  </label>
                ) : null}
                {checkoutOptions.References ? (
                  <label className="full">Referencia (opcional)
                    <input autoCorrect="on" spellCheck={true} value={references} onChange={(e) => setReferences(e.target.value)} placeholder="Introduce una referencia" />
                  </label>
                ) : null}
              </div>
            </div>
          </article>
        ) : null}

        {!checkoutOptionsLoading && checkoutOptions.PaymentMetod ? (
          <article className="card open">
            <button type="button" className="card-toggle" onClick={() => setOpenSection((prev) => (prev === "payment" ? null : "payment"))}>
              <h3>Método de pago</h3>
              {openSection === "payment" ? <FiChevronDown aria-hidden="true" /> : <FiChevronRight aria-hidden="true" />}
            </button>
            <div className={`section-content ${openSection === "payment" ? "open" : ""}`}>
              <div className="grid">
                <label className="full" ref={fieldRefs.paymentMethod}>
                  <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}>
                    <option value="transferencia">Transferencia bancaria</option>
                    <option value="efectivo">Dinero en efectivo</option>
                    {!usesSimplifiedCheckout ? (
                      <option value="tarjeta" disabled={!cardEnabled}>
                        {cardEnabled ? "Tarjeta de crédito o débito" : "Tarjeta de crédito o débito (no disponible)"}
                      </option>
                    ) : null}
                    {!usesSimplifiedCheckout ? <option value="enlace">Enlace de pago</option> : null}
                  </select>
                  {errors.paymentMethod ? <small>{errors.paymentMethod}</small> : null}
                </label>
              </div>
            </div>
          </article>
        ) : null}

        <button type="button" className="submit" onClick={handleSubmit} disabled={submitting || checkoutOptionsLoading || checkoutOptionsFailed || isStripeReturn}>
          {submitting ? <LoadingSkeleton variant="inline" label="Procesando..." /> : "Preparar pedido"}
        </button>
      </section>
      <CatalogSocialFooter businessId={businessId} />
    </main>
  );
};
