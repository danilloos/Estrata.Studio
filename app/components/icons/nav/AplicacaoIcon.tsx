import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Aplicação. Desenho próprio. */
export function AplicacaoIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M1 17.2h3.6v3.3H1z" {...props}>
      <path d="M8.5 4h8M10 4v6.5M15 4v6.5M7 10.5h10v5H7zM17 14.5V9.5l4.5-2v7zM7.5 15.5h9a2.4 2.4 0 0 1 0 5h-9a2.4 2.4 0 0 1 0-5z" />
    </NavIconBase>
  );
}
