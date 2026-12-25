import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Produção: três colunas abertas de alturas crescentes sobre a linha de base. Origem: desenho próprio. */
export function ProducaoIcon(props: NavIconProps) {
  return (
    <NavIconBase {...props}>
      <path d="M3.5 21v-7h4v7" />
      <path d="M10 21V9.5h4V21" />
      <path d="M16.5 21V5h4v16" />
      <path d="M2.5 21h19" />
    </NavIconBase>
  );
}
