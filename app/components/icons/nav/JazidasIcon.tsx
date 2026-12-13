import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Jazidas e pedreiras: Cava de pedreira em bancadas, com degraus nos dois lados. Origem: desenho próprio. */
export function JazidasIcon(props: NavIconProps) {
  return (
    <NavIconBase {...props}>
      <path d="M3 5.5 H6 L7.5 10 H9 L10.5 15 H13.5 L15 10 H16.5 L18 5.5 H21" />
      <line x1="3" y1="20.5" x2="21" y2="20.5" />
    </NavIconBase>
  );
}
