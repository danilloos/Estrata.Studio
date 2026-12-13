import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Não conformidades: Triângulo de alerta. Origem: Lucide (triangle-alert), ISC. */
export function NaoConformidadesIcon(props: NavIconProps) {
  return (
    <NavIconBase {...props}>
      <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" />
      <path d="M12 9v4" />
      <path d="M12 17h.01" />
    </NavIconBase>
  );
}
