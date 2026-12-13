import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Fichas de ensaio: Folha com linhas e um corpo de prova cilíndrico ao lado. Origem: desenho próprio. */
export function FichasEnsaioIcon(props: NavIconProps) {
  return (
    <NavIconBase {...props}>
      <path d="M4 3.5 H11 L14 6.5 V20.5 H4 Z" />
      <line x1="6.5" y1="11" x2="11.5" y2="11" />
      <line x1="6.5" y1="15" x2="11.5" y2="15" />
      <path d="M15.5 12.5 A2.75 1.25 0 0 1 21 12.5 A2.75 1.25 0 0 1 15.5 12.5" />
      <path d="M15.5 12.5 V18 A2.75 1.25 0 0 0 21 18 V12.5" />
    </NavIconBase>
  );
}
