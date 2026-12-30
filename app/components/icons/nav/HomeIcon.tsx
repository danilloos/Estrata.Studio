import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Visão geral. Desenho próprio. */
export function HomeIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M12.6 2.6h8.8v6.3h-8.8z" {...props}>
      <path d="M3.5 3.5h7v8.5h-7zM13.5 12h7v8.5h-7zM3.5 15.5h7v5h-7z" />
    </NavIconBase>
  );
}
