import { NavIconBase, type NavIconProps } from "../nav/NavIconBase";

/** Enviar arquivo (A13). Origem: Lucide (upload), ISC. */
export function EnviarArquivoIcon(props: NavIconProps) {
  return (
    <NavIconBase {...props}>
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <path d="m17 8-5-5-5 5" />
      <path d="M12 3v12" />
    </NavIconBase>
  );
}
