import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Empreiteiras. Desenho próprio. */
export function EmpreiteirasIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M2 15.5h20V19H2z" {...props}>
      <path d="M4.5 15.5a7.5 8.5 0 0 1 15 0M9.5 7.8v5M14.5 7.8v5" />
    </NavIconBase>
  );
}
