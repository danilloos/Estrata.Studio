import { NavIconBase, type NavIconProps } from "../nav/NavIconBase";

/** Superfície anulada (F05): contorno da superfície riscado. Origem: desenho próprio. */
export function SuperficieAnuladaIcon(props: NavIconProps) {
  return (
    <NavIconBase {...props}>
      <path d="M3 16 7 6l9-2 5 8-7 8z" />
      <path d="M4 4l16 16" />
    </NavIconBase>
  );
}
