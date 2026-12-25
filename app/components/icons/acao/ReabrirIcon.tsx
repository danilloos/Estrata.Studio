import { NavIconBase, type NavIconProps } from "../nav/NavIconBase";

/** Reabrir (A24). Origem: Lucide (lock-open), ISC. */
export function ReabrirIcon(props: NavIconProps) {
  return (
    <NavIconBase {...props}>
      <rect width="18" height="11" x="3" y="11" rx="2" ry="2" />
      <path d="M7 11V7a5 5 0 0 1 9.9-1" />
    </NavIconBase>
  );
}
