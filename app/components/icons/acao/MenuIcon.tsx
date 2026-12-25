import { NavIconBase, type NavIconProps } from "../nav/NavIconBase";

/** Menu (A27). Origem: Lucide (menu), ISC. */
export function MenuIcon(props: NavIconProps) {
  return (
    <NavIconBase {...props}>
      <path d="M4 6h16" />
      <path d="M4 12h16" />
      <path d="M4 18h16" />
    </NavIconBase>
  );
}
