import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Fornecedores. Desenho próprio. */
export function FornecedoresIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M6.5 13.8h6v3.6h-6z" {...props}>
      <path d="M3.5 8.5h17v12h-17zM3.5 8.5l2.5-5h12l2.5 5M12 3.5v5" />
    </NavIconBase>
  );
}
