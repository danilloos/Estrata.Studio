import { NavIconBase, type NavIconProps } from "../nav/NavIconBase";

/** Buscar (A09). Origem: Lucide (search), ISC. */
export function BuscarIcon(props: NavIconProps) {
  return (
    <NavIconBase {...props}>
      <circle cx="11" cy="11" r="8" />
      <path d="m21 21-4.3-4.3" />
    </NavIconBase>
  );
}
