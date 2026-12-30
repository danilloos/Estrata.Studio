import { NavIconBase, type NavIconProps } from "../nav/NavIconBase";

/** Validar / aprovar (A18). Desenho próprio. */
export function ValidarIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M6.6 12.3l1.6-1.6 2.6 2.6 5-5 1.6 1.6-6.6 6.6z" {...props}>
      <path d="M12 3a9 9 0 1 0 .01 0" />
    </NavIconBase>
  );
}
