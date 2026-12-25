import { NavIconBase, type NavIconProps } from "../nav/NavIconBase";

/** Baixar (A14). Origem: Lucide (download), ISC. */
export function BaixarIcon(props: NavIconProps) {
  return (
    <NavIconBase {...props}>
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <path d="m7 10 5 5 5-5" />
      <path d="M12 15V3" />
    </NavIconBase>
  );
}
