import { NavIconBase, type NavIconProps } from "../nav/NavIconBase";

/** Devolver (A25). Origem: Lucide (undo-2), ISC. */
export function DevolverIcon(props: NavIconProps) {
  return (
    <NavIconBase {...props}>
      <path d="M9 14 4 9l5-5" />
      <path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11" />
    </NavIconBase>
  );
}
