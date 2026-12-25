import { NavIconBase, type NavIconProps } from "../nav/NavIconBase";

/** Voltar (A16). Origem: Lucide (arrow-left), ISC. */
export function VoltarIcon(props: NavIconProps) {
  return (
    <NavIconBase {...props}>
      <path d="m12 19-7-7 7-7" />
      <path d="M19 12H5" />
    </NavIconBase>
  );
}
