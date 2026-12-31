import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Etiquetas: a etiqueta deitada, com a tarja do código, o QR e as linhas. Desenho próprio. */
export function EtiquetasIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M3 5h18v4.5H3z" {...props}>
      <path d="M3 5h18v14H3zM3 9.5h18M6 12.5h4v3.5H6zM13.5 12.5h4.5M13.5 16h4.5" />
    </NavIconBase>
  );
}
