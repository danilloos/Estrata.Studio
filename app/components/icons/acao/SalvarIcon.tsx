import { NavIconBase, type NavIconProps } from "../nav/NavIconBase";

/** Salvar (A02). Desenho próprio. */
export function SalvarIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M7 12.5h10v8H7z" {...props}>
      <path d="M3.5 3.5h13l4 4v13h-17zM7.5 3.5v5h8v-5" />
    </NavIconBase>
  );
}
