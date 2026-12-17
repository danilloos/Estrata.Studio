import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Cadastro rodoviário: pista vista de cima, com o eixo tracejado e as bordas. Origem: desenho próprio. */
export function CadastroRodoviarioIcon(props: NavIconProps) {
  return (
    <NavIconBase {...props}>
      <path d="M7 3 L4 21" />
      <path d="M17 3 L20 21" />
      <path d="M12 4 V7" />
      <path d="M12 10.5 V13.5" />
      <path d="M12 17 V20" />
    </NavIconBase>
  );
}
