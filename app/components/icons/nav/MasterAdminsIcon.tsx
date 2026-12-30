import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Master Admins. Desenho próprio. */
export function MasterAdminsIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M3 18.2h18v3H3z" {...props}>
      <path d="M3.8 16 2.5 6.5l5.5 4 4-6.5 4 6.5 5.5-4L20.2 16z" />
    </NavIconBase>
  );
}
