import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Dimensionamento: Seção do pavimento em trapézio, em camadas, com cota vertical ao lado. Origem: desenho próprio. */
export function DimensionamentoIcon(props: NavIconProps) {
  return (
    <NavIconBase {...props}>
      <path d="M3 19.5 L5.5 5 H14.5 L17 19.5 Z" />
      <path d="M5.3 9 H14.7" />
      <path d="M4.5 14 H15.6" />
      <line x1="20" y1="5" x2="20" y2="19.5" />
      <line x1="19" y1="5" x2="21.5" y2="5" />
      <line x1="19" y1="19.5" x2="21.5" y2="19.5" />
    </NavIconBase>
  );
}
