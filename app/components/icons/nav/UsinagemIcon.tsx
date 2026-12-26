import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Usinagem. Desenho próprio. */
export function UsinagemIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M1.5 20.5 5.2 15.5 9 20.5z" {...props}>
      <path d="M12.5 3.5h5.5v10h-5.5zM13.5 13.5v7M17 13.5v7M21 3.5v17M5 16 12.5 6.5M10.5 20.5h11" />
    </NavIconBase>
  );
}
