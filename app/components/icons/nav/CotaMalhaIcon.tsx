import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Cota da malha: Grade de três por três pontos. Origem: Lucide (grid-3x3), ISC. */
export function CotaMalhaIcon(props: NavIconProps) {
  return (
    <NavIconBase {...props}>
      <rect width="18" height="18" x="3" y="3" rx="2" />
      <path d="M3 9h18" />
      <path d="M3 15h18" />
      <path d="M9 3v18" />
      <path d="M15 3v18" />
    </NavIconBase>
  );
}
