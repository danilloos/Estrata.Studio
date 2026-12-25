import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Pilhas de RAP: pilha simétrica sobre a linha de base. Origem: desenho próprio. */
export function PilhasRapIcon(props: NavIconProps) {
  return (
    <NavIconBase {...props}>
      <path d="M5 21l4.9-10.2a2.4 2.4 0 0 1 4.2 0L19 21" />
      <path d="M3 21h18" />
    </NavIconBase>
  );
}
