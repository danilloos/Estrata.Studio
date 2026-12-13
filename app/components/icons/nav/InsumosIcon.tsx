import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Insumos padrão: Caixa de arquivo para insumos. Origem: Lucide (archive), ISC. */
export function InsumosIcon(props: NavIconProps) {
  return (
    <NavIconBase {...props}>
      <rect width="20" height="5" x="2" y="3" rx="1" />
      <path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8" />
      <path d="M10 12h4" />
    </NavIconBase>
  );
}
