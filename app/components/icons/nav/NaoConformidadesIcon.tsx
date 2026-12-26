import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Não conformidades. Desenho próprio. */
export function NaoConformidadesIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M10.9 9h2.2v5.6h-2.2zM10.9 16h2.2v2.2h-2.2z" {...props}>
      <path d="M12 3.5 21.5 20.5h-19z" />
    </NavIconBase>
  );
}
