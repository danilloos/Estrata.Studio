import { NavIconBase, type NavIconProps } from "../nav/NavIconBase";

/** Menu (A27). Desenho próprio. */
export function MenuIcon(props: NavIconProps) {
  return (
    <NavIconBase {...props}>
      <path d="M3.5 6h17M3.5 12h17M3.5 18h17" />
    </NavIconBase>
  );
}
