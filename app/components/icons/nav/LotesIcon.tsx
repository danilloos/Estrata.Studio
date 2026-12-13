import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Lotes: Três faixas lado a lado, a do meio em destaque. Origem: desenho próprio. */
export function LotesIcon(props: NavIconProps) {
  return (
    <NavIconBase {...props}>
      <rect x="3.5" y="3.5" width="4.5" height="17" rx="1" strokeDasharray="2.5 3" />
      <rect x="9.75" y="3.5" width="4.5" height="17" rx="1" />
      <rect x="16" y="3.5" width="4.5" height="17" rx="1" strokeDasharray="2.5 3" />
    </NavIconBase>
  );
}
