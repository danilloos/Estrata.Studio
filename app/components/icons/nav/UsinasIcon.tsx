import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Usinas. Desenho próprio. */
export function UsinasIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M3.5 12h7v8.5h-7z" {...props}>
      <path d="M3.5 8 7 3.8 10.5 8v12.5h-7zM13.5 8 17 3.8 20.5 8v12.5h-7zM1.8 20.5h20.4" />
    </NavIconBase>
  );
}
