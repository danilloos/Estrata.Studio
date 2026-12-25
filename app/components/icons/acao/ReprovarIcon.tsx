import { NavIconBase, type NavIconProps } from "../nav/NavIconBase";

/** Reprovar (A19). Origem: Lucide (circle-x), ISC. */
export function ReprovarIcon(props: NavIconProps) {
  return (
    <NavIconBase {...props}>
      <circle cx="12" cy="12" r="10" />
      <path d="m15 9-6 6" />
      <path d="m9 9 6 6" />
    </NavIconBase>
  );
}
