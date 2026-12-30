import { NavIconBase, type NavIconProps } from "../nav/NavIconBase";

/** Ver detalhe (A21). Desenho próprio. */
export function VerDetalheIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M12 8.8a3.2 3.2 0 1 0 .01 0z" {...props}>
      <path d="M2 12c2.5-4.5 6-6.5 10-6.5s7.5 2 10 6.5c-2.5 4.5-6 6.5-10 6.5S4.5 16.5 2 12z" />
    </NavIconBase>
  );
}
