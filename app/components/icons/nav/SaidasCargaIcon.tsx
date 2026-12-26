import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Saídas de carga. Desenho próprio. */
export function SaidasCargaIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M2.5 7.2h6V4l6 5-6 5v-3.2h-6z" {...props}>
      <path d="M2.5 16.5h19v-3.2L19 10h-2.5v6.5M6 17a1.9 1.9 0 1 0 .01 0M17.5 17a1.9 1.9 0 1 0 .01 0" />
    </NavIconBase>
  );
}
