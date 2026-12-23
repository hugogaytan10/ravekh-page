import { Link } from "react-router-dom";

const paragraphs = [
  "La adquisición de determinados paquetes comerciales de RAVEKH incluye, como beneficio adicional y sin costo adicional al precio del paquete, el acceso temporal a un plan de suscripción de alguno de nuestros sistemas durante un periodo de seis meses.",
  "El sistema, plan, funcionalidades y características correspondientes al beneficio serán los especificados en la descripción comercial del paquete adquirido.",
  "El periodo de vigencia comenzará a partir de la activación del beneficio en la cuenta del cliente, conforme a las condiciones de activación aplicables.",
  "Una vez concluido el periodo de seis meses, y en caso de que el cliente no haya contratado voluntariamente un plan de pago, su cuenta será migrada automáticamente a la modalidad gratuita del sistema, quedando sujeta a las funcionalidades, capacidades y limitaciones correspondientes a dicha modalidad.",
  "La finalización del beneficio no generará cargos automáticos, penalizaciones, adeudos ni obligaciones de contratación posterior.",
  "El cliente podrá contratar en cualquier momento cualquiera de los planes disponibles, conforme a sus necesidades y a las tarifas y condiciones vigentes al momento de la contratación.",
  "La finalización del beneficio no implica por sí misma la eliminación de la cuenta ni de la información registrada. El acceso y la gestión de dicha información estarán sujetos a las capacidades del plan activo y a las políticas de conservación de datos del sistema.",
  "La propiedad de los productos físicos adquiridos y sus garantías aplicables serán independientes de la contratación, renovación o vencimiento de la suscripción.",
  "El beneficio de suscripción no constituye la adquisición de una licencia perpetua del software ni la cesión de derechos de propiedad intelectual sobre los sistemas de RAVEKH.",
] as const;

export const CommercialPackagesPolicyPage = () => (
  <main className="min-h-screen bg-fondo-oscuro text-white px-4 py-10 md:px-10">
    <div className="max-w-5xl mx-auto">
      <Link to="/politicas" className="inline-flex mb-6 text-sm underline">
        ← Volver a políticas
      </Link>

      <div className="rounded-2xl border border-white/20 bg-white/5 p-5 md:p-8">
        <h1 className="text-3xl md:text-4xl font-bold">Políticas para la compra de productos y paquetes comerciales</h1>
        <p className="text-white/80 mt-2">
          Aplicables a compras realizadas en Mercado Libre y mediante publicaciones de cuentas asociadas a RAVEKH en Facebook y otras redes sociales de RAVEKH.
        </p>

        <section className="rounded-xl border border-white/15 bg-black/20 p-4 mt-8">
          <h2 className="font-semibold text-xl">Beneficio de suscripción incluido en paquetes comerciales</h2>
          <div className="grid gap-4 text-white/85 mt-4 leading-relaxed">
            {paragraphs.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
          </div>
        </section>
      </div>
    </div>
  </main>
);
