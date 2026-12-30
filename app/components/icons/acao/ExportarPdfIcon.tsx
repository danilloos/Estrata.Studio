import { NavIconBase, type NavIconProps } from "../nav/NavIconBase";

/** Exportar PDF (A11). Desenho próprio. */
export function ExportarPdfIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M14.5 2.7 19.8 8h-5.3z" {...props}>
      <path d="M5 3.5h10l4 4v13H5zM8.5 9.5h3M8.5 13h7M8.5 16.5h7" />
    </NavIconBase>
  );
}
