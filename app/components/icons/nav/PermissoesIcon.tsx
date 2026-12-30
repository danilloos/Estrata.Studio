import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Permissões. Desenho próprio. */
export function PermissoesIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M12 10.9h10.2v5.3h-2.4v-3h-1.9v3h-2.4v-3H12z" {...props}>
      <path d="M7.2 7.8a4.2 4.2 0 1 0 .01 0" />
    </NavIconBase>
  );
}
