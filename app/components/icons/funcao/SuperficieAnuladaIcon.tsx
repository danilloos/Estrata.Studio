import { NavIconBase, type NavIconProps } from "../nav/NavIconBase";

/** Superfície anulada (F05). Desenho próprio. */
export function SuperficieAnuladaIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M2.3 3.8 3.8 2.3l17.9 17.9-1.5 1.5z" {...props}>
      <path d="M2.5 15 9 4.5l6.5 3 6 9-9 4z" />
    </NavIconBase>
  );
}
