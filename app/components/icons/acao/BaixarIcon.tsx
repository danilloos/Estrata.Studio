import { NavIconBase, type NavIconProps } from "../nav/NavIconBase";

/** Baixar (A14). Desenho próprio. */
export function BaixarIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M3 15h2.8v3.2h12.4V15H21v6H3z" {...props}>
      <path d="M12 3v11.5M7.5 10l4.5 4.5 4.5-4.5" />
    </NavIconBase>
  );
}
