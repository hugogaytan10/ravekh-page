import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { FiArrowUpRight, FiBarChart2, FiBox, FiClipboard, FiCreditCard, FiGrid, FiPlus, FiSmartphone, FiUsers } from "react-icons/fi";
import { FaApple, FaBurger, FaGooglePlay, FaMugHot, FaPizzaSlice, FaUtensils } from "react-icons/fa6";
import { FreeCatalogLoginModal } from "../../main-catalog/components/FreeCatalogLoginModal";
import { FeatureUnlockModal } from "../../pos/shared/ui/FeatureUnlockModal";
import { catalogPlans, buildCatalogCheckoutPlan, hasStoredPosSession, LOGIN_POS_PATH, type CatalogCheckoutPlan, type VerticalCatalogPlan } from "../../ravekh-segment/pages/catalogPricingShared";
import { trackMetaEvent } from "../../../../../scripts/metaPixel";
import "../../main-catalog/pages/MainCatalogPage.css";
import "./MainPosPage.css";

const features = [
  { icon: <FiGrid />, title: "Mesas y zonas", text: "Organiza mesas y cuentas por zona." },
  { icon: <FaUtensils />, title: "Comandas y ventas", text: "Registra platillos y variantes." },
  { icon: <FiCreditCard />, title: "Cobros y caja", text: "Registra pagos y cierra tu caja." },
  { icon: <FiBox />, title: "Inventario", text: "Consulta existencias y movimientos." },
  { icon: <FiBarChart2 />, title: "Reportes de ventas", text: "Revisa tus ventas por periodo según tu plan." },
  { icon: <FiUsers />, title: "Equipo y sucursales", text: "Gestiona tu equipo según tu plan." },
];

const dishes = [
  { name: "Hamburguesa", price: 145, icon: <FaBurger /> },
  { name: "Pizza artesanal", price: 180, icon: <FaPizzaSlice /> },
  { name: "Café americano", price: 45, icon: <FaMugHot /> },
];

const planHeadings = {
  ESSENTIAL: "Ventas sin límite",
  START: "Operación con mesas",
  PRO: "Gestión de varias áreas",
};

const businesses: { id: number; name: string; image?: string }[] = [
  { id: 25, name: "Candy Movil" },
  { id: 105, name: "Las papash", image: "https://res.cloudinary.com/dban2urdk/image/upload/v1769922572/x7vryqjdnfuhocqbuv3e.jpg" },
  { id: 729, name: "El Fogon Del Polo" },
  { id: 646, name: "Lattea Coffee" },
  { id: 639, name: "Mantra Cafe", image: "https://res.cloudinary.com/dban2urdk/image/upload/v1793728769/jtk51oyg3ojgnajexxgl.jpg" },
  { id: 696, name: "Eloteria El Popeye" },
];

const downloadStores = [
  { platform: "ios", name: "App Store", icon: <FaApple />, url: "https://apps.apple.com/mx/app/ravekh-pos/id6737247096" },
  { platform: "android", name: "Google Play", icon: <FaGooglePlay />, url: "https://play.google.com/store/apps/details?id=com.catalogoravekh" },
];

function getCurrentStore() {
  const userAgent = typeof navigator === "undefined" ? "" : navigator.userAgent;
  const isIOS = /iPhone|iPad|iPod/i.test(userAgent) ||
    (typeof navigator !== "undefined" && navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const platform = isIOS ? "ios" : /Android/i.test(userAgent) ? "android" : null;
  return downloadStores.find(store => store.platform === platform);
}

function StoreDownloads({ store }: { store: ReturnType<typeof getCurrentStore> }) {
  return (
    <div className="restaurant-downloads" role="group" aria-label="Descargar RAVEKH POS">
      <div className="restaurant-downloads__heading"><FiSmartphone aria-hidden="true" /> Descarga la app</div>
      <div className="restaurant-downloads__links">
        {(store ? [store] : downloadStores).map(item =>
          <a key={item.platform} className="restaurant-download" href={item.url}>
            <span className="restaurant-download__icon" aria-hidden="true">{item.icon}</span>
            <span><small>Descargar en</small><strong>{item.name}</strong></span>
          </a>
        )}
      </div>
    </div>
  );
}

function RestaurantPreview() {
  return (
    <div className="restaurant-preview" role="img" aria-label="Vista ilustrativa de RAVEKH POS con menú y cuenta de una mesa">
      <div className="restaurant-screen">
        <div className="restaurant-screen__bar"><div className="restaurant-screen__dots"><i /><i /><i /></div><strong>RAVEKH POS</strong><span>● En línea</span></div>
        <div className="restaurant-screen__body">
          <div className="restaurant-screen__sidebar"><b>R</b><FiGrid /><FaUtensils /><FiBarChart2 /><FiBox /></div>
          <div className="restaurant-screen__menu">
            <small>RESTAURANTE</small><strong>Menú</strong>
            <div className="restaurant-screen__tabs"><span>Platillos</span><span>Bebidas</span></div>
            <div className="restaurant-screen__dishes">{dishes.map((dish, index) => <div key={dish.name}>
              <div className={`restaurant-dish-art restaurant-dish-art--${index}`}>{dish.icon}<FiPlus className="restaurant-dish-art__plus" /></div>
              <b>{dish.name}</b><small>${dish.price}.00</small>
            </div>)}</div>
          </div>
          <div className="restaurant-ticket">
            <div className="restaurant-ticket__label"><FiClipboard /> Cuenta abierta</div>
            <strong>Mesa 04</strong>
            <div className="restaurant-ticket__row"><span>1 × Hamburguesa</span><b>$145</b></div>
            <div className="restaurant-ticket__row"><span>2 × Café</span><b>$90</b></div>
            <div className="restaurant-ticket__total"><span>Total</span><b>$235</b></div>
            <div className="restaurant-ticket__pay">Cobrar cuenta</div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function MainPosPage() {
  const navigate = useNavigate();
  const store = getCurrentStore();
  const [menuOpen, setMenuOpen] = useState(false);
  const [loginPlan, setLoginPlan] = useState<CatalogCheckoutPlan | null>(null);
  const [unlockPlan, setUnlockPlan] = useState<CatalogCheckoutPlan | null>(null);

  const choosePlan = (plan: VerticalCatalogPlan) => {
    trackMetaEvent("Contact", { content_name: plan.name, plan_price: plan.price });
    const checkout = buildCatalogCheckoutPlan(plan);
    if (!checkout) { navigate(LOGIN_POS_PATH); return; }
    if (hasStoredPosSession()) setUnlockPlan(checkout);
    else setLoginPlan(checkout);
  };

  return (
    <main className="catalog-landing restaurant-landing">
      <header className="catalog-landing-nav-shell">
        <div className="catalog-landing-nav">
          <Link className="catalog-landing-brand" to="/mainpos"><span>R</span><div><strong>RAVEKH</strong><small>PUNTO DE VENTA</small></div></Link>
          <button className="catalog-landing-menu" type="button" aria-label="Menú de navegación" aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}><span /><span /></button>
          <nav className={menuOpen ? "is-open" : ""}>
            {[["#negocios", "Negocios"], ["#funciones", "Funciones"], ["#como-funciona", "Cómo funciona"], ["#planes", "Planes"]].map(([href, label]) => <a key={href} href={href} onClick={() => setMenuOpen(false)}>{label}</a>)}
          </nav>
          <div className="catalog-landing-nav-actions">
            <Link className="catalog-landing-text-link" to={LOGIN_POS_PATH}>Entrar</Link>
            <a className="catalog-landing-pill catalog-landing-pill--dark" href="#planes">Empezar</a>
          </div>
        </div>
      </header>
      <section className="catalog-landing-hero">
        <div className="catalog-landing-container catalog-landing-hero__grid">
          <div className="catalog-landing-hero__copy">
            <span className="catalog-landing-kicker">RAVEKH POS · RESTAURANTES</span>
            <h1>Cada mesa,<br /><em>bajo control.</em></h1>
            <p>Ventas, mesas e inventario de tu restaurante desde el celular o la computadora.</p>
            <div className="catalog-landing-hero__actions">
              {[
                ["Empezar gratis", "catalog-landing-button--primary"],
                ["Cómo funciona", "catalog-landing-button--secondary"],
              ].map(([label, style]) => store
                ? <a key={label} className={`catalog-landing-button ${style}`} href={store.url}>{label}</a>
                : <Link key={label} className={`catalog-landing-button ${style}`} to={`${LOGIN_POS_PATH}?mode=signup`}>{label}</Link>
              )}
            </div>
            <StoreDownloads store={store} />
          </div>
          <RestaurantPreview />
        </div>
      </section>
      <section className="catalog-landing-section restaurant-businesses" id="negocios">
        <div className="catalog-landing-container">
          <div className="catalog-landing-heading"><span>NEGOCIOS CON RAVEKH POS</span><h2>Restaurantes que nos eligen.</h2></div>
          <div className="restaurant-businesses__grid">
            {businesses.map(item => <Link className="restaurant-business" key={item.id} to={`/catalogo/${item.id}`}>
              <div className="restaurant-business__cover">
                <span className="restaurant-business__initials" aria-hidden="true">{item.name.split(" ").map(word => word[0]).slice(0, 2).join("")}</span>
                {item.image && <img src={item.image} alt="" loading="lazy" onError={event => { event.currentTarget.hidden = true; }} />}
              </div>
              <div className="restaurant-business__info"><strong>{item.name}</strong><FiArrowUpRight aria-hidden="true" /></div>
            </Link>)}
          </div>
        </div>
      </section>
      <section className="catalog-landing-section" id="funciones">
        <div className="catalog-landing-container">
          <div className="catalog-landing-heading"><span>FUNCIONES</span><h2>Del primer pedido al cierre.</h2><p>Mesas y variantes disponibles desde Start.</p></div>
          <div className="catalog-landing-feature-grid">{features.map(({ icon, title, text }) => <article className="catalog-landing-feature-card" key={title}><span className="catalog-landing-icon">{icon}</span><h3>{title}</h3><p>{text}</p></article>)}</div>
        </div>
      </section>
      <section className="catalog-landing-section catalog-landing-section--ink" id="como-funciona">
        <div className="catalog-landing-container catalog-landing-process">
          <div className="catalog-landing-heading catalog-landing-heading--light"><span>ASÍ FUNCIONA</span><h2>Empieza en cuatro pasos.</h2></div>
          <div className="catalog-landing-steps">{[
            ["01", "Configura tu negocio", "Crea tu cuenta y registra tu restaurante."],
            ["02", "Agrega tu menú", "Carga platillos y precios."],
            ["03", "Organiza tus mesas", "Configura zonas con Start o Pro."],
            ["04", "Vende y revisa", "Cobra, cierra caja y consulta reportes."],
          ].map(([number, title, text]) => <article key={number}><b>{number}</b><div><h3>{title}</h3><p>{text}</p></div></article>)}</div>
        </div>
      </section>
      <section className="catalog-landing-section catalog-landing-pricing" id="planes">
        <div className="catalog-landing-container">
          <div className="catalog-landing-heading catalog-landing-heading--center"><span>PLANES RAVEKH POS</span><h2>Elige según tu operación.</h2></div>
          <div className="catalog-landing-pricing-grid">{catalogPlans.map(plan => <article key={plan.name} className={`catalog-landing-plan ${plan.recommended ? "catalog-landing-plan--recommended" : ""}`}>
            {plan.recommended && <span className="catalog-landing-plan__badge">IDEAL PARA MESAS</span>}
            <div className="catalog-landing-plan__name"><span>{plan.checkoutPlanKey ? plan.name : "Gratuito"}</span><h3>{plan.checkoutPlanKey ? planHeadings[plan.checkoutPlanKey] : "Prueba el punto de venta"}</h3></div>
            <div className="catalog-landing-plan__price"><strong>{plan.price}</strong><span>{plan.periodLabel}</span></div>
            <p className="catalog-landing-plan__includes">LO QUE INCLUYE</p>
            <ul>{plan.benefits.slice(0, 4).map(benefit => <li key={benefit}><span>✓</span>{benefit}</li>)}</ul>
            <details className="restaurant-plan-details"><summary>Ver detalles</summary><ul>{plan.benefits.slice(4).map(benefit => <li key={benefit}><span>✓</span>{benefit}</li>)}</ul></details>
            <button type="button" className={`catalog-landing-plan__button ${plan.recommended ? "catalog-landing-plan__button--primary" : ""}`} onClick={() => choosePlan(plan)}>{plan.checkoutPlanKey ? `Elegir ${plan.name}` : "Comenzar gratis"}</button>
          </article>)}</div>
        </div>
      </section>
      <section className="catalog-landing-final"><div className="catalog-landing-container catalog-landing-final__inner">
        <div><span>RAVEKH POS</span><h2>Haz más sencilla la operación de tu restaurante.</h2></div>
        <div><a className="catalog-landing-button catalog-landing-button--light" href="#planes">Ver planes</a><Link className="catalog-landing-final__whatsapp" to={LOGIN_POS_PATH}>Entrar al sistema →</Link></div>
      </div></section>
      <footer className="catalog-landing-footer"><div className="catalog-landing-container">
        <Link className="catalog-landing-brand catalog-landing-brand--footer" to="/"><span>R</span><div><strong>RAVEKH</strong><small>SOFTWARE PARA NEGOCIOS</small></div></Link>
        <p>Punto de venta para restaurantes.</p><div><Link to="/maincatalogo">Catálogo digital</Link><Link to="/politicas">Políticas</Link></div>
      </div></footer>
      <FreeCatalogLoginModal open={Boolean(loginPlan)} planName={loginPlan?.name} onAuthenticated={() => { setUnlockPlan(loginPlan); setLoginPlan(null); }} onClose={() => setLoginPlan(null)} />
      <FeatureUnlockModal open={Boolean(unlockPlan)} onClose={() => setUnlockPlan(null)} title={`Activa ${unlockPlan?.name ?? "tu plan"}`} message="Completa el pago para activar el plan seleccionado." buttonText="Continuar al pago" unlockFeature="Pos" initialPlan={unlockPlan ? { amount: unlockPlan.amount, plan: unlockPlan.plan, label: unlockPlan.name } : undefined} onPaymentSuccess={() => navigate("/MainSales")} />
    </main>
  );
}
