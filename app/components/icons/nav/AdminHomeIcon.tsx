import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Visão geral (admin). Desenho próprio. */
export function AdminHomeIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M11.5 4h4.2v6h-4.2zM6.8 14H11v6H6.8z" {...props}>
      <path d="M3 7h8M16 7h5M3 17h3.5M11.5 17H21" />
    </NavIconBase>
  );
}
