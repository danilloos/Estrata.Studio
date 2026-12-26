import { NavIconBase, type NavIconProps } from "../nav/NavIconBase";

/** Editar (A03). Desenho próprio. */
export function EditarIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M2.6 21.4v-6.2l6.2 6.2z" {...props}>
      <path d="M15.5 3.5l5 5L8.5 20.5h-5v-5zM12.3 6.7l5 5" />
    </NavIconBase>
  );
}
