import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Unidades geotécnicas: corte com fronteira ondulada entre solos e grãos. Origem: desenho próprio. */
export function UnidadesGeotecnicasIcon(props: NavIconProps) {
  return (
    <NavIconBase {...props}>
      <rect x="3" y="4" width="18" height="16" rx="1.5" />
      <path d="M3 11c3-3 6 3 9 0s6 3 9 0" />
      <path d="M7 16.5h.01" />
      <path d="M12 17h.01" />
      <path d="M17 16.5h.01" />
    </NavIconBase>
  );
}
