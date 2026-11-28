import { Link } from "react-router-dom";
import "./Delivery.css";
import jalioChat from "./assets/jalio-chat.jpeg";
import jalioInteresados from "./assets/jalio-interesados.jpeg";
import jalioPedidos from "./assets/jalio-pedidos.jpeg";
import jalioRepartidoresNegocios from "./assets/jalio-repartidores-negocios.jpeg";

export const DeliveryLandingPage = () => (
  <div className="delivery-page">
    <div className="delivery-hero">
      <header className="delivery-header">
        <Link className="delivery-brand" to="/delivery" aria-label="Jalio, inicio">Jalio</Link>
        <Link className="delivery-header__link" to="/delivery/privacidad">Privacidad</Link>
      </header>

      <main>
        <section className="delivery-section delivery-hero__content">
          <div>
            <span className="delivery-label">Entregas locales</span>
            <h1>Negocios y repartidores en tiempo real.</h1>
            <p>Encuentra quién entregue tus productos o descubre pedidos disponibles en tu zona.</p>
            <strong>Gratis. Sin comisiones. Sin intermediarios.</strong>
          </div>
          <img src={jalioRepartidoresNegocios} alt="Negocio y repartidor usando Jalio en tiempo real" />
        </section>
      </main>
    </div>

    <section className="delivery-step delivery-step--business">
      <div className="delivery-section">
        <div>
          <span className="delivery-label">Para negocios</span>
          <h2>Publica tus pedidos.</h2>
          <p>Indica qué necesitas entregar y encuentra repartidores locales disponibles para llevar tus productos.</p>
        </div>
        <img src={jalioPedidos} alt="Pantalla de Jalio para publicar y administrar pedidos" />
      </div>
    </section>

    <section className="delivery-step delivery-step--courier">
      <div className="delivery-section">
        <img src={jalioInteresados} alt="Selección de repartidores interesados en un pedido de Jalio" />
        <div>
          <span className="delivery-label">Para repartidores</span>
          <h2>Encuentra pedidos cerca de ti.</h2>
          <p>Revisa las solicitudes disponibles en tu zona y genera ingresos realizando entregas.</p>
        </div>
      </div>
    </section>

    <section className="delivery-step delivery-step--chat">
      <div className="delivery-section">
        <div>
          <span className="delivery-label">Contacto directo</span>
          <h2>Acuerden cada entrega.</h2>
          <p>Negocio y repartidor conversan directamente para coordinar el pedido, sin intermediarios.</p>
        </div>
        <img src={jalioChat} alt="Conversación entre un negocio y un repartidor en Jalio" />
      </div>
    </section>

    <section className="delivery-free">
      <div className="delivery-section">
        <div className="delivery-free__zero" aria-label="Cero por ciento">0%</div>
        <div>
          <span className="delivery-label">Sin comisiones</span>
          <h2>Lo que acuerdan es entre ustedes.</h2>
          <p>Jalio no cobra a negocios ni repartidores por conectarse ni añade cargos por entrega.</p>
        </div>
      </div>
    </section>

    <footer className="delivery-footer">
      <div className="delivery-footer__inner">
        <span>© 2026 Jalio</span>
        <Link to="/delivery/privacidad">Política de privacidad</Link>
      </div>
    </footer>
  </div>
);
