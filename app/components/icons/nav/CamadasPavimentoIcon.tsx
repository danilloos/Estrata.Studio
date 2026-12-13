import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Camadas de pavimento: Corte transversal em degraus, camadas de espessuras diferentes (fina no topo, grossa embaixo, com grãos na base). Origem: desenho próprio. */
export function CamadasPavimentoIcon(props: NavIconProps) {
  return (
    <NavIconBase {...props}>
      <path d="M7 4.5 H17 V8.5 H19.5 V13 H21.5 V19.5 H2.5 V13 H4.5 V8.5 H7 Z" />
      <path d="M7 8.5 H17" />
      <path d="M4.5 13 H19.5" />
      <path d="M7 16.5 h.01 M12 16.5 h.01 M17 16.5 h.01" />
    </NavIconBase>
  );
}
