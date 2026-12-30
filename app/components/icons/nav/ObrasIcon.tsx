import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Obras. Desenho próprio. */
export function ObrasIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M8.3 11h7.4l1.2 4H7.1z" {...props}>
      <path d="M10.5 3.5h3L18 19H6zM3 20h18" />
    </NavIconBase>
  );
}
