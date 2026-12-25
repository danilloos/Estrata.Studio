import { NavIconBase, type NavIconProps } from "../nav/NavIconBase";

/** Fechar (A15). Origem: Lucide (x), ISC. */
export function FecharIcon(props: NavIconProps) {
  return (
    <NavIconBase {...props}>
      <path d="M18 6 6 18" />
      <path d="m6 6 12 12" />
    </NavIconBase>
  );
}
