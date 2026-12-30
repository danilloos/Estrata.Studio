import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Amostras: o pote com a etiqueta. Desenho próprio. */
export function AmostrasIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M5.5 7.5h13v13h-13z" {...props}>
      <path d="M5.5 7.5h13v13h-13zM7 3.5h10v4H7zM8.5 11.5h7v5h-7zM10.5 14h3" />
    </NavIconBase>
  );
}
