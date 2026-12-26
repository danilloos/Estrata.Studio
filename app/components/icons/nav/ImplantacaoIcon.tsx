import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Implantação. Desenho próprio. */
export function ImplantacaoIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M5.8 3.5h14.7l-3.2 4.3 3.2 4.3H5.8z" {...props}>
      <path d="M5 2.5v18M2 20.5h6" />
    </NavIconBase>
  );
}
