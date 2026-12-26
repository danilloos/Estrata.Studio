import { NavIconBase, type NavIconProps } from "../nav/NavIconBase";

/** Entrar (A26). Desenho próprio. */
export function EntrarIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M10 7l6 5-6 5z" {...props}>
      <path d="M11 3.5h9.5v17H11M2.5 12h8" />
    </NavIconBase>
  );
}
