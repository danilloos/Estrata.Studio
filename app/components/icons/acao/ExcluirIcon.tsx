import { NavIconBase, type NavIconProps } from "../nav/NavIconBase";

/** Excluir / remover (A04). Desenho próprio. */
export function ExcluirIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M3 4.2h18v2.6H3z" {...props}>
      <path d="M5.5 7.5h13l-1 13h-11zM10 11.5v5M14 11.5v5M9 4.5V3h6v1.5" />
    </NavIconBase>
  );
}
