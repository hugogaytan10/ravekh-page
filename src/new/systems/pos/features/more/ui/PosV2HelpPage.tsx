import {useState} from "react";
import {FiCopy, FiHelpCircle, FiMail, FiPhone} from "react-icons/fi";
import {PosV2Shell} from "../../../shared/ui/PosV2Shell";
import "./PosV2HelpPage.css";

const EMAIL = String(import.meta.env.VITE_POS_SUPPORT_EMAIL ?? "").trim();
const PHONE = String(import.meta.env.VITE_POS_SUPPORT_PHONE ?? "").trim();
const contacts = [
  {id: "email", title: "Correo electrónico", value: EMAIL, Icon: FiMail},
  {id: "phone", title: "Teléfono", value: PHONE, Icon: FiPhone},
].filter(contact => contact.value);

export const PosV2HelpPage = () => {
  const [feedback, setFeedback] = useState("");
  const copy = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setFeedback(label + " copiado.");
    } catch {
      setFeedback("No pudimos copiar automáticamente. Selecciona el correo o el teléfono para copiarlo.");
    }
  };
  return <PosV2Shell title="Ayuda" subtitle="Contacta al equipo de Ravekh">
    <section className="pos-help" aria-label="Contacto con soporte">
      <header className="pos-help__intro">
        <span className="pos-help__symbol" aria-hidden="true"><FiHelpCircle /></span>
        <h2>Estamos para ayudarte</h2>
        <p>Copia nuestro correo o teléfono para contactar al equipo de Ravekh.</p>
      </header>
      <div className="pos-help__contacts">
        {contacts.map(({id, title, value, Icon}) => <article key={id} className="pos-help__card">
          <h3><Icon aria-hidden="true" />{title}</h3>
          <p className="pos-help__value">{value}</p>
          <div className="pos-help__actions">
            <button type="button" aria-label={"Copiar " + title.toLowerCase()} onClick={() => void copy(value, id === "email" ? "Correo" : "Teléfono")}><FiCopy aria-hidden="true" />Copiar</button>
          </div>
        </article>)}
      </div>
      {feedback && <p className="pos-help__feedback" role="status">{feedback}</p>}
    </section>
  </PosV2Shell>;
};
