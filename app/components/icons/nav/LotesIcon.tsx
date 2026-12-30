import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Lotes. Desenho próprio. */
export function LotesIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M11.5 3.5h5l-4 17h-5z" {...props}>
      <path d="M6.5 3.5h15l-4 17h-15zM11.5 3.5l-4 17M16.5 3.5l-4 17" />
    </NavIconBase>
  );
}
