import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Pilhas de RAP. Desenho próprio. */
export function PilhasRapIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M8.3 13.6h7.4l3.6 6.9H4.7z" {...props}>
      <path d="M2 20.5h20M4.5 20.5 12 6l7.5 14.5M8 4.5h.01M16 4.5h.01" />
    </NavIconBase>
  );
}
