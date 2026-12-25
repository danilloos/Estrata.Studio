import { NavIconBase, type NavIconProps } from "../nav/NavIconBase";

/** Seção de corte traçada no mapa (F06): linha tracejada com setas nas pontas. Origem: desenho próprio. */
export function SecaoCorteIcon(props: NavIconProps) {
  return (
    <NavIconBase {...props}>
      <path d="M3 17h18" strokeLinecap="butt" strokeDasharray="4 3" />
      <path d="M5 17V6" />
      <path d="M2.5 8.5 5 6l2.5 2.5" />
      <path d="M19 17V6" />
      <path d="M16.5 8.5 19 6l2.5 2.5" />
    </NavIconBase>
  );
}
