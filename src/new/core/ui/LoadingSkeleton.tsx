import './LoadingSkeleton.css';

type Props = {variant?: 'inline'; label?: string};

/** Progress is for actions or refreshes; content skeletons share the loaded view's layout. */
export function LoadingSkeleton({label = 'Cargando contenido'}: Props) {
  return <span className="rvk-loading-progress" role="status" aria-busy="true">{label}</span>;
}
