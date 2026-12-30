import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Unidades geotécnicas. Desenho próprio. */
export function UnidadesGeotecnicasIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M3.5 9.2c3-2 5.5 2 8.5 0s5.5-2 8.5 0v4.6c-3-2-5.5 2-8.5 0s-5.5-2-8.5 0z" {...props}>
      <path d="M3.5 3.5h17v17h-17zM7 18h.01M12 17.5h.01M17 18h.01" />
    </NavIconBase>
  );
}
