import { NavIconBase, type NavIconProps } from "../nav/NavIconBase";

/** Enviar arquivo (A13). Desenho próprio. */
export function EnviarArquivoIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M3 15h2.8v3.2h12.4V15H21v6H3z" {...props}>
      <path d="M12 15V4M7.5 8.5 12 4l4.5 4.5" />
    </NavIconBase>
  );
}
