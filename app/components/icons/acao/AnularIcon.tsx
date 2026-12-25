import { NavIconBase, type NavIconProps } from "../nav/NavIconBase";

/** Anular (A06). Origem: Lucide (ban), ISC. */
export function AnularIcon(props: NavIconProps) {
  return (
    <NavIconBase {...props}>
      <circle cx="12" cy="12" r="10" />
      <path d="M4.929 4.929 19.07 19.071" />
    </NavIconBase>
  );
}
