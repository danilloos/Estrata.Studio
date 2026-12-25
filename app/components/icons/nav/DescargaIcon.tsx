import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Descarga: seta de massa caindo sobre uma pilha. Origem: desenho próprio. */
export function DescargaIcon(props: NavIconProps) {
  return (
    <NavIconBase {...props}>
      <path d="M12 3v7" />
      <path d="m9 7 3 3 3-3" />
      <path d="M5 21l4.5-6.5a3 3 0 0 1 5 0L19 21" />
      <path d="M3 21h18" />
    </NavIconBase>
  );
}
