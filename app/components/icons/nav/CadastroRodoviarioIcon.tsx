import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Cadastro rodoviário. Desenho próprio. */
export function CadastroRodoviarioIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M11 13.5h2v7.9h-2z" {...props}>
      <path d="M4 3.5h16v10H4zM8 7h4M8 10h8" />
    </NavIconBase>
  );
}
