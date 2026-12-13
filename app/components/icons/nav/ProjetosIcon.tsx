import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Projetos: Percurso com ponto de partida e de chegada. Origem: Lucide (route), ISC. */
export function ProjetosIcon(props: NavIconProps) {
  return (
    <NavIconBase {...props}>
      <path d="M9 5h8.5a1 1 0 010 7h-11a1 1 0 000 7H15" />
      <circle cx="18" cy="19" r="3" />
      <circle cx="6" cy="5" r="3" />
    </NavIconBase>
  );
}
