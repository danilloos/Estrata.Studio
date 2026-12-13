import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Produção: Colunas ocas de alturas crescentes sobre a linha de base: quantidade produzida por período. Origem: desenho próprio. */
export function ProducaoIcon(props: NavIconProps) {
  return (
    <NavIconBase {...props}>
      <rect x="3.5" y="14.5" width="3.5" height="6" />
      <rect x="10.25" y="10" width="3.5" height="10.5" />
      <rect x="17" y="5.5" width="3.5" height="15" />
      <path d="M2.5 20.5 H21.5" />
    </NavIconBase>
  );
}
