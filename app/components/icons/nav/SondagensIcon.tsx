import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Sondagens: Furo vertical atravessando camadas de solo. Origem: desenho próprio. */
export function SondagensIcon(props: NavIconProps) {
  return (
    <NavIconBase {...props}>
      <line x1="3" y1="4.5" x2="21" y2="4.5" />
      <path d="M9.5 4.5 V18 Q9.5 20.5 12 20.5 Q14.5 20.5 14.5 18 V4.5" />
      <line x1="3.5" y1="10" x2="9.5" y2="10" />
      <line x1="14.5" y1="10" x2="20.5" y2="10" />
      <line x1="3.5" y1="15" x2="9.5" y2="15" />
      <line x1="14.5" y1="15" x2="20.5" y2="15" />
    </NavIconBase>
  );
}
