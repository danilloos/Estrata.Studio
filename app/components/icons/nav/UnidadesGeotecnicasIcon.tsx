import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Unidades geotécnicas: Bloco de terreno com fronteira ondulada entre duas camadas. Origem: desenho próprio. */
export function UnidadesGeotecnicasIcon(props: NavIconProps) {
  return (
    <NavIconBase {...props}>
      <path d="M3.5 8 H16 V20.5 H3.5 Z" />
      <path d="M3.5 8 L8 4 H20.5 L16 8" />
      <path d="M20.5 4 V16.5 L16 20.5" />
      <path d="M3.5 14 Q6 12 9.5 14 T16 14" />
      <line x1="6.5" y1="17.5" x2="9" y2="17.5" />
      <line x1="11.5" y1="18" x2="13.5" y2="18" />
    </NavIconBase>
  );
}
