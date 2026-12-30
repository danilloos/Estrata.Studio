import { NavIconBase, type NavIconProps } from "../nav/NavIconBase";

/** Seção de corte traçada no mapa (F06). Desenho próprio. */
export function SecaoCorteIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M1 16h6l-3 5.5zM17 16h6l-3 5.5z" {...props}>
      <path d="M4 17V7.5h3.5M10.3 7.5h3.4M16.5 7.5H20V17" />
    </NavIconBase>
  );
}
