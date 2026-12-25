import { NavIconBase, type NavIconProps } from "../nav/NavIconBase";

/** Copiar (A20). Origem: Lucide (copy), ISC. */
export function CopiarIcon(props: NavIconProps) {
  return (
    <NavIconBase {...props}>
      <rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
      <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
    </NavIconBase>
  );
}
