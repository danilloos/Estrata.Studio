import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Recebimento de testemunhos: a peça chega à caixa. Desenho próprio. */
export function RecebimentoIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M3.5 15h17v5.5h-17z" {...props}>
      <path d="M3.5 11v9.5h17V11M3.5 15h17M9.5 3h5v5.5h-5zM12 8.5v3.8M10 10.8l2 2 2-2" />
    </NavIconBase>
  );
}
