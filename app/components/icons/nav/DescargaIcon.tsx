import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Descarga: seta para baixo sobre uma linha: o material desce e pousa. Origem: Lucide (arrow-down-to-line), ISC. */
export function DescargaIcon(props: NavIconProps) {
  return (
    <NavIconBase {...props}>
      <path d="M12 17V3" />
      <path d="m6 11 6 6 6-6" />
      <path d="M19 21H5" />
    </NavIconBase>
  );
}
