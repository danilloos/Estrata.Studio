import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Laboratórios. Desenho próprio. */
export function LaboratoriosIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M8.1 13.8h7.8l2.6 5.1h-13z" {...props}>
      <path d="M9.5 3.5v6L3.8 20.5h16.4L14.5 9.5v-6M7.5 3.5h9" />
    </NavIconBase>
  );
}
