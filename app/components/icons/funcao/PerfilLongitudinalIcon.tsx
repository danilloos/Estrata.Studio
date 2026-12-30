import { NavIconBase, type NavIconProps } from "../nav/NavIconBase";

/** Perfil longitudinal (F07, M21). Desenho próprio. */
export function PerfilLongitudinalIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M2 14.3l20-2.6v2.8L2 17.1z" {...props}>
      <path d="M2 11.5l4-5 4 3 5-6 3 4 4-2M2 20.5h20" />
    </NavIconBase>
  );
}
