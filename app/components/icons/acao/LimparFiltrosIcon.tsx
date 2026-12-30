import { NavIconBase, type NavIconProps } from "../nav/NavIconBase";

/** Limpar filtros (A08). Desenho próprio. */
export function LimparFiltrosIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M2.5 4.5h16l-3.2 4H5.7z" {...props}>
      <path d="M2.5 4.5h16l-6 7.5v7.5l-4-2.5v-5zM16 14.5l5 5M21 14.5l-5 5" />
    </NavIconBase>
  );
}
