import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Ensaios. Desenho próprio. */
export function EnsaiosIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M9.3 8.8h5.4v7.2H9.3z" {...props}>
      <path d="M3 3.5h18M5 3.5v17M19 3.5v17M2.5 20.5h19M12 3.5V7M8 7h8M8 17.8h8M12 17.8v2.7" />
    </NavIconBase>
  );
}
