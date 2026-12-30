import { NavIconBase, type NavIconProps } from "../nav/NavIconBase";

/** Carga de arquivo (F02). Desenho próprio. */
export function CargaArquivoIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M8 14l4-4.8 4 4.8z" {...props}>
      <path d="M5 3.5h10l4 4v13H5zM12 18v-4.5" />
    </NavIconBase>
  );
}
