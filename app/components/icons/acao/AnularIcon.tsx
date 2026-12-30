import { NavIconBase, type NavIconProps } from "../nav/NavIconBase";

/** Anular (A06). Desenho próprio. */
export function AnularIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M5.1 6.8 6.8 5.1 18.9 17.2l-1.7 1.7z" {...props}>
      <path d="M12 3a9 9 0 1 0 .01 0" />
    </NavIconBase>
  );
}
