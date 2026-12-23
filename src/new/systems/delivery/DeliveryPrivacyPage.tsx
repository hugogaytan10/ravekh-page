import { Link } from "react-router-dom";
import "./Delivery.css";

export const DeliveryPrivacyPage = () => (
  <div className="delivery-page delivery-page--privacy">
    <header className="delivery-header">
      <Link className="delivery-brand" to="/delivery" aria-label="Jalio, inicio">
        Jalio
      </Link>
    </header>

    <main className="delivery-privacy">
      <Link className="delivery-privacy__back" to="/delivery">Volver a Jalio</Link>
      <h1>Política de privacidad</h1>
      <p className="delivery-privacy__lead">
        Esta política explica qué información puede tratar Jalio, para qué se utiliza y qué opciones tienen las personas usuarias.
      </p>
      <p className="delivery-privacy__updated">Última actualización: 28 de noviembre de 2026</p>

      <div className="delivery-privacy__sections">
        <section>
          <h2>1. Responsable y alcance</h2>
          <p>Jalio es un producto de Ravekh, responsable del tratamiento de los datos utilizados por la aplicación. Esta política aplica a negocios y repartidores que usan Jalio y sus servicios relacionados.</p>
        </section>

        <section>
          <h2>2. Información que podemos tratar</h2>
          <ul>
            <li>Datos de registro y contacto, como nombre, correo electrónico y teléfono.</li>
            <li>Datos del negocio o del perfil de repartidor que la persona usuaria proporcione.</li>
            <li>Información de pedidos y entregas necesaria para conectar a negocios con repartidores.</li>
            <li>Ubicación aproximada o precisa cuando se autorice y sea necesaria para mostrar oportunidades cercanas o facilitar una entrega.</li>
            <li>Datos técnicos y de diagnóstico, como tipo de dispositivo, versión de la aplicación, dirección IP y registros de errores.</li>
          </ul>
        </section>

        <section>
          <h2>3. Cómo usamos la información</h2>
          <p>Usamos la información para crear y administrar perfiles, mostrar pedidos o repartidores cercanos, facilitar el contacto y la coordinación de entregas, brindar soporte, proteger la plataforma, prevenir usos indebidos y mejorar su funcionamiento.</p>
        </section>

        <section>
          <h2>4. Permisos de ubicación</h2>
          <p>La ubicación se trata únicamente cuando la persona usuaria concede el permiso correspondiente. El permiso puede revocarse desde la configuración del dispositivo; al hacerlo, algunas funciones basadas en cercanía podrían dejar de estar disponibles.</p>
        </section>

        <section>
          <h2>5. Compartición de información</h2>
          <p>Compartimos solo la información necesaria entre el negocio y el repartidor para coordinar una entrega. También podemos usar proveedores tecnológicos que nos ayudan a operar, alojar, proteger y dar soporte a la plataforma. No vendemos datos personales.</p>
        </section>

        <section>
          <h2>6. Conservación y seguridad</h2>
          <p>Conservamos la información durante el tiempo necesario para prestar el servicio, resolver controversias y cumplir obligaciones legales. Aplicamos medidas técnicas y organizativas razonables para proteger los datos, aunque ningún sistema ofrece seguridad absoluta.</p>
        </section>

        <section>
          <h2>7. Derechos y eliminación de datos</h2>
          <p>Las personas usuarias pueden solicitar acceso, corrección, oposición o eliminación de sus datos y de su cuenta escribiendo a <a href="mailto:ravekh@ravekh.com">ravekh@ravekh.com</a>. La solicitud debe incluir la información necesaria para identificar la cuenta. Podremos conservar datos cuando exista una obligación legal o una razón legítima aplicable.</p>
        </section>

        <section>
          <h2>8. Menores de edad</h2>
          <p>Jalio no está dirigido a menores de 18 años. Si detectamos que recibimos datos de una persona menor de edad sin autorización válida, tomaremos medidas razonables para eliminarlos.</p>
        </section>

        <section>
          <h2>9. Cambios y contacto</h2>
          <p>Podemos actualizar esta política para reflejar cambios en la aplicación o en los requisitos legales. Publicaremos la versión vigente en esta misma dirección. Para preguntas o solicitudes de privacidad, escribe a <a href="mailto:ravekh@ravekh.com">ravekh@ravekh.com</a>.</p>
        </section>
      </div>
    </main>

    <footer className="delivery-footer">
      <div className="delivery-footer__inner">
        <span>© 2026 Jalio</span>
        <Link to="/delivery">Inicio</Link>
      </div>
    </footer>
  </div>
);
