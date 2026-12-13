import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Visão geral (admin): Controles deslizantes de configuração. Origem: Lucide (settings-2), ISC. */
export function AdminHomeIcon(props: NavIconProps) {
  return (
    <NavIconBase {...props}>
      <path d="M14 17H5" />
      <path d="M19 7h-9" />
      <circle cx="17" cy="17" r="3" />
      <circle cx="7" cy="7" r="3" />
    </NavIconBase>
  );
}
