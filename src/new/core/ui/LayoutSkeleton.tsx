import {cloneElement, Fragment, type ReactElement} from 'react';
import './LayoutSkeleton.css';

export function SkeletonText() {
  return <span className="rvk-layout-skeleton__text" aria-hidden="true">Contenido</span>;
}

/** Children use the same HTML structure and CSS classes as the loaded view. */
export function SkeletonRows({children, count = 1, label = 'Cargando contenido'}: {children: ReactElement; count?: number; label?: string}) {
  return <>{Array.from({length: count}, (_, index) => <Fragment key={index}>{cloneElement(children, {'data-skeleton': true, 'aria-busy': true, 'aria-label': label} as Record<string, unknown>)}</Fragment>)}</>;
}
