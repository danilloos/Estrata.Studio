import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Auditoria. Desenho próprio. */
export function AuditoriaIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M15.6 10.8a4.4 4.4 0 1 0 .01 0zM15.6 12.8a2.4 2.4 0 1 1-.01 0zM18.2 19.2l1.4-1.4 3.2 3.2-1.4 1.4z" {...props}>
      <path d="M12 20.5H4.5v-17h13v5M8 7.5h6M8 11h3" />
    </NavIconBase>
  );
}
