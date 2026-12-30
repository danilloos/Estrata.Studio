import { NavIconBase, type NavIconProps } from "../nav/NavIconBase";

/** Imprimir (A12). Desenho próprio. */
export function ImprimirIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M6.5 13h11v8h-11z" {...props}>
      <path d="M7 8.5v-5h10v5M7 16.5H3.5v-8h17v8H17" />
    </NavIconBase>
  );
}
