import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Pilhas de RAP: Pilha cônica de material sobre a linha de base. Origem: desenho próprio. */
export function PilhasRapIcon(props: NavIconProps) {
  return (
    <NavIconBase {...props}>
      <path d="M4 20.5 L9.5 9 Q12 5.5 14.5 9 L20 20.5" />
      <line x1="3" y1="20.5" x2="21" y2="20.5" />
    </NavIconBase>
  );
}
