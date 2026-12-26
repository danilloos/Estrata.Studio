import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Concessões. Desenho próprio. */
export function ConcessoesIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M7 8h3v4.5H7zM14 8h3v4.5h-3z" {...props}>
      <path d="M3.5 20.5v-16h17v16M3.5 8h17M1.5 20.5h4M18.5 20.5h4" />
    </NavIconBase>
  );
}
