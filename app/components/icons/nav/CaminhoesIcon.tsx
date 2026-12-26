import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Caminhões. Desenho próprio. */
export function CaminhoesIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M2 13.2 12.8 4l1.6 6L4 15.4z" {...props}>
      <path d="M4.5 16.5h17v-3.2L19 10h-3.5v6.5M6 17a1.9 1.9 0 1 0 .01 0M17.5 17a1.9 1.9 0 1 0 .01 0" />
    </NavIconBase>
  );
}
