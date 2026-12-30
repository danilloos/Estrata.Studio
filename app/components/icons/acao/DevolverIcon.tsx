import { NavIconBase, type NavIconProps } from "../nav/NavIconBase";

/** Devolver (A25). Desenho próprio. */
export function DevolverIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M10 2.8v11.4L2.8 8.5z" {...props}>
      <path d="M9 8.5h6.5a6 6 0 0 1 0 12H7" />
    </NavIconBase>
  );
}
