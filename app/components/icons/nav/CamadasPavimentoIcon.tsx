import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Camadas de pavimento. Desenho próprio. */
export function CamadasPavimentoIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M2.1 9.3h19.8v4H2.1z" {...props}>
      <path d="M3 3.5h18v4.5H3zM3 14.5h18v6H3zM7 17.5h.01M12 18h.01M17 17h.01" />
    </NavIconBase>
  );
}
