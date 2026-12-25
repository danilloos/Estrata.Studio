import { NavIconBase, type NavIconProps } from "../nav/NavIconBase";

/** Validar / aprovar (A18). Origem: Lucide (circle-check), ISC. */
export function ValidarIcon(props: NavIconProps) {
  return (
    <NavIconBase {...props}>
      <circle cx="12" cy="12" r="10" />
      <path d="m9 12 2 2 4-4" />
    </NavIconBase>
  );
}
