import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Fresagem. Desenho próprio. */
export function FresagemIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M12 12.9a3.8 3.8 0 1 0 .01 0z" {...props}>
      <path d="M6 5h14.5v7H6zM6 8 1.5 3.5M19 12v4.5M16.8 16.5h5.7M1.5 20.5h7" />
    </NavIconBase>
  );
}
