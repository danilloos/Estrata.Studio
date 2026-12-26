import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Dimensionamento. Desenho próprio. */
export function DimensionamentoIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M6.1 9.3h15.8v4H6.1z" {...props}>
      <path d="M7 3.5h14V8H7zM7 14.5h14v6H7zM2.8 3.5v17M1.2 3.5h3.2M1.2 20.5h3.2" />
    </NavIconBase>
  );
}
