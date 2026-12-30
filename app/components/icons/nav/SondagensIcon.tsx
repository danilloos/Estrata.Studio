import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Sondagens. Desenho próprio. */
export function SondagensIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M10.3 14.5h3.4v7h-3.4z" {...props}>
      <path d="M12 3 5 14.5M12 3l7 11.5M12 3v9M1.5 14.5h7M15.5 14.5h7" />
    </NavIconBase>
  );
}
