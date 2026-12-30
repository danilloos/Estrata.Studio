import { NavIconBase, type NavIconProps } from "../nav/NavIconBase";

/** Abrir no mapa (A22). Desenho próprio. */
export function AbrirNoMapaIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M12 6.9a2.8 2.8 0 1 0 .01 0z" {...props}>
      <path d="M12 21.2C7.5 16.3 5 13 5 9.7a7 7 0 0 1 14 0c0 3.3-2.5 6.6-7 11.5z" />
    </NavIconBase>
  );
}
