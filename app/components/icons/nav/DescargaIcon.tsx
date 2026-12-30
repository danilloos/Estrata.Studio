import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Descarga. Desenho próprio. */
export function DescargaIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M4 20.5 9.5 13h5l5.5 7.5z" {...props}>
      <path d="M12 2.5v8M8.5 7l3.5 3.5L15.5 7M2 20.5h20" />
    </NavIconBase>
  );
}
