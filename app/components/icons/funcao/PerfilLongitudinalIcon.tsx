import { NavIconBase, type NavIconProps } from "../nav/NavIconBase";

/** Perfil longitudinal (F07, M21): linha do terreno e linha de projeto tracejada. Origem: desenho próprio. */
export function PerfilLongitudinalIcon(props: NavIconProps) {
  return (
    <NavIconBase {...props}>
      <path d="M3 12l4.5-4.5L12 13l4-7 5 5" />
      <path d="M3 18l18-3" strokeDasharray="2 4" />
      <path d="M3 21h18" />
    </NavIconBase>
  );
}
