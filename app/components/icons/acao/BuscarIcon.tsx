import { NavIconBase, type NavIconProps } from "../nav/NavIconBase";

/** Buscar (A09). Desenho próprio. */
export function BuscarIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M15 16.8l1.8-1.8 5.2 5.2-1.8 1.8z" {...props}>
      <path d="M10.5 3.5a7 7 0 1 0 .01 0" />
    </NavIconBase>
  );
}
