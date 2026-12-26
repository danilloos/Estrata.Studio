import { NavIconBase, type NavIconProps } from "../nav/NavIconBase";

/** Filtrar (A07). Desenho próprio. */
export function FiltrarIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M3 4.5h18l-3.6 4.4H6.6z" {...props}>
      <path d="M3 4.5h18l-7 8.5v7.5L10 18v-5z" />
    </NavIconBase>
  );
}
