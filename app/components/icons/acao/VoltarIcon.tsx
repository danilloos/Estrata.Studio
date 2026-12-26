import { NavIconBase, type NavIconProps } from "../nav/NavIconBase";

/** Voltar (A16). Desenho próprio. */
export function VoltarIcon(props: NavIconProps) {
  return (
    <NavIconBase {...props}>
      <path d="M20.5 12h-17M10 5.5 3.5 12l6.5 6.5" />
    </NavIconBase>
  );
}
