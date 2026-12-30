import { NavIconBase, type NavIconProps } from "../nav/NavIconBase";

/** Exportar planilha (A10). Desenho próprio. */
export function ExportarPlanilhaIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M8.2 10.5h7.6v3.2H8.2z" {...props}>
      <path d="M5 3.5h10l4 4v13H5zM8.2 10.5h7.6v7H8.2zM12 13.5v4" />
    </NavIconBase>
  );
}
