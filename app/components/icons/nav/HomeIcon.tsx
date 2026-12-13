import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Visão geral: Painel de quatro blocos de tamanhos diferentes. Origem: Lucide (layout-dashboard), ISC. */
export function HomeIcon(props: NavIconProps) {
  return (
    <NavIconBase {...props}>
      <rect width="7" height="9" x="3" y="3" rx="1" />
      <rect width="7" height="5" x="14" y="3" rx="1" />
      <rect width="7" height="9" x="14" y="12" rx="1" />
      <rect width="7" height="5" x="3" y="16" rx="1" />
    </NavIconBase>
  );
}
