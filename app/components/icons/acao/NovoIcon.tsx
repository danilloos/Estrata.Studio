import { NavIconBase, type NavIconProps } from "../nav/NavIconBase";

/** Novo / criar / registrar (A01). Origem: Lucide (plus), ISC. */
export function NovoIcon(props: NavIconProps) {
  return (
    <NavIconBase {...props}>
      <path d="M5 12h14" />
      <path d="M12 5v14" />
    </NavIconBase>
  );
}
