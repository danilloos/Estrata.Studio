import { NavIconBase, type NavIconProps } from "../nav/NavIconBase";

/** Descartar rascunho (A05). Desenho próprio. */
export function DescartarRascunhoIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M14.5 2.7 19.8 8h-5.3z" {...props}>
      <path d="M5 3.5h10l4 4v13H5zM9.3 11.5l5.4 5.4M14.7 11.5l-5.4 5.4" />
    </NavIconBase>
  );
}
