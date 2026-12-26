import { NavIconBase, type NavIconProps } from "../nav/NavIconBase";

/** Reabrir (A24). Desenho próprio. */
export function ReabrirIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M4 10.5h16v10.4H4zM11 13.6v4.2h2v-4.2z" {...props}>
      <path d="M7.5 10.5V7a4.5 4.5 0 0 1 8.7-1.6" />
    </NavIconBase>
  );
}
