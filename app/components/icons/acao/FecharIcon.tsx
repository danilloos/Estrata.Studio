import { NavIconBase, type NavIconProps } from "../nav/NavIconBase";

/** Fechar (A15). Desenho próprio. */
export function FecharIcon(props: NavIconProps) {
  return (
    <NavIconBase {...props}>
      <path d="M5 5l14 14M19 5 5 19" />
    </NavIconBase>
  );
}
