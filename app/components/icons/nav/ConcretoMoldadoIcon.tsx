import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Concreto moldado: cilindro (corpo de prova) em perspectiva, com a tampa de cima e a linha de base. Origem: desenho próprio. */
export function ConcretoMoldadoIcon(props: NavIconProps) {
  return (
    <NavIconBase {...props}>
      <ellipse cx="12" cy="6" rx="6" ry="2.5" />
      <path d="M6 6v11.5c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5V6" />
      <path d="M6 11.5c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5" />
    </NavIconBase>
  );
}
