import "./LoadingSkeleton.css";

type Props = {
  variant?: "inline" | "list" | "cards" | "form" | "detail" | "chart" | "messages";
  label?: string;
};

export function LoadingSkeleton({variant = "list", label = "Cargando contenido"}: Props) {
  if (variant === "inline") return <span className="rvk-loading-progress" role="status" aria-busy="true">{label}</span>;
  const line = (width: string, key?: number) => <span key={key} className="rvk-skeleton__line" style={{width}} />;
  return <span className={"rvk-skeleton rvk-skeleton--" + variant} role="status" aria-busy="true" aria-label={label}>
    <span className="rvk-skeleton__shapes" aria-hidden="true">
      {variant === "chart" ? <>{line("48%")}<span className="rvk-skeleton__chart">{[42, 76, 58, 95, 67, 84].map((height, i) => <span key={i} style={{height}} />)}</span></> :
        variant === "cards" ? <span className="rvk-skeleton__grid">{[0, 1, 2, 3].map(i => <span key={i} className="rvk-skeleton__card"><span className="rvk-skeleton__image" />{line("85%")}{line("55%")}</span>)}</span> :
        variant === "detail" ? <span className="rvk-skeleton__detail"><span className="rvk-skeleton__image" /><span className="rvk-skeleton__fields">{line("76%")}{line("48%")}<span className="rvk-skeleton__input" />{line("88%")}<span className="rvk-skeleton__input" /></span></span> :
        variant === "form" ? <>{line("60%")}{[0, 1, 2].map(i => <span key={i} className="rvk-skeleton__fields">{line("36%")}<span className="rvk-skeleton__input" /></span>)}</> :
        variant === "messages" ? [0, 1, 2].map(i => <span key={i} className={"rvk-skeleton__bubble" + (i % 2 ? " is-outgoing" : "")}>{line("76%")}{line("52%")}</span>) :
        [0, 1, 2].map(i => <span key={i} className="rvk-skeleton__row"><span className="rvk-skeleton__avatar" /><span className="rvk-skeleton__fields">{line("64%")}{line("88%")}</span></span>)}
    </span>
  </span>;
}
