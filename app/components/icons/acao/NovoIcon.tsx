import { NavIconBase, type NavIconProps } from "../nav/NavIconBase";

/** Novo / criar / registrar (A01). Desenho próprio. */
export function NovoIcon(props: NavIconProps) {
  return (
    <NavIconBase {...props}>
      <path d="M12 4.5v15M4.5 12h15" />
    </NavIconBase>
  );
}
