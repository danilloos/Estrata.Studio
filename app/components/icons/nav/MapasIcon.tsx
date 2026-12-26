import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Mapas. Desenho próprio. */
export function MapasIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M9 3.5l6 2v15l-6-2z" {...props}>
      <path d="M3 5.5l6-2 6 2 6-2v15l-6 2-6-2-6 2zM9 3.5v15M15 5.5v15" />
    </NavIconBase>
  );
}
