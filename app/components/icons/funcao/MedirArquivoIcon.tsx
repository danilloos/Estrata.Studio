import { NavIconBase, type NavIconProps } from "../nav/NavIconBase";

/** Medir arquivo (F03). Desenho próprio. */
export function MedirArquivoIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M14.5 2.7 19.8 8h-5.3z" {...props}>
      <path d="M5 3.5h10l4 4v13H5zM8.5 14.5h7M8.5 12v5M15.5 12v5" />
    </NavIconBase>
  );
}
