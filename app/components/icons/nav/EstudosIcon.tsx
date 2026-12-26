import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Estudos e dosagem. Desenho próprio. */
export function EstudosIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M7 11.8h1.7v-1.7h2.4v1.7h1.8v-1.2h2.3v1.2H17v2.2H7z" {...props}>
      <path d="M5 3.5h14v5H5zM5 8.5h14v5.5H5zM5 14h14v6.5H5z" />
    </NavIconBase>
  );
}
