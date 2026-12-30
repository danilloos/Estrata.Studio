import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Trechos homogêneos. Desenho próprio. */
export function TrechosHomogeneosIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M8.5 4.5h7v7h-7z" {...props}>
      <path d="M2.5 4.5h19v7h-19zM2.5 15v5.5M8.5 15v5.5M15.5 15v5.5M21.5 15v5.5M2.5 17.8h19" />
    </NavIconBase>
  );
}
