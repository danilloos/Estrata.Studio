import { NavIconBase, type NavIconProps } from "../nav/NavIconBase";

/** Superfície topográfica (F01, M37). Desenho próprio. */
export function SuperficieTopograficaIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M9 4.5l6.5 3-3 13z" {...props}>
      <path d="M2.5 15 9 4.5l6.5 3 6 9-9 4zM9 4.5l3.5 16 3-13" />
    </NavIconBase>
  );
}
