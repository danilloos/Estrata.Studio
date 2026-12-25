import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Lotes: três faixas lado a lado, a do meio mais alta. Origem: desenho próprio. */
export function LotesIcon(props: NavIconProps) {
  return (
    <NavIconBase {...props}>
      <rect x="3.5" y="6" width="4.5" height="12" rx="1" />
      <rect x="9.75" y="3" width="4.5" height="18" rx="1" />
      <rect x="16" y="6" width="4.5" height="12" rx="1" />
    </NavIconBase>
  );
}
