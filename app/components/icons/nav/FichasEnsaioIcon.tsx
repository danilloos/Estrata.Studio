import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Fichas de ensaio. Desenho próprio. */
export function FichasEnsaioIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M8 14h8v3.6H8z" {...props}>
      <path d="M5 3.5h10l4 4v13H5zM8.5 8h3M8.5 11.3h7" />
    </NavIconBase>
  );
}
