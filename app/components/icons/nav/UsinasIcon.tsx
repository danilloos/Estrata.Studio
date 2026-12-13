import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Usinas: Silo de usina com cúpula e faixas. Origem: desenho próprio. */
export function UsinasIcon(props: NavIconProps) {
  return (
    <NavIconBase {...props}>
      <path d="M7.5 16.5 V8.5 A4.5 4.5 0 0 1 16.5 8.5 V16.5 Z" />
      <line x1="7.5" y1="12.5" x2="16.5" y2="12.5" />
      <line x1="8.5" y1="16.5" x2="7" y2="20.5" />
      <line x1="15.5" y1="16.5" x2="17" y2="20.5" />
      <line x1="4" y1="20.5" x2="20" y2="20.5" />
    </NavIconBase>
  );
}
