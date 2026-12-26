import { NavIconBase, type NavIconProps } from "./NavIconBase";

/** Concreto moldado. Desenho próprio. */
export function ConcretoMoldadoIcon(props: NavIconProps) {
  return (
    <NavIconBase cheio="M5.6 5.6 9.2 4.8 12.2 14H8.4z" {...props}>
      <path d="M3 16.5h18.5v-3.2L19 10h-2.5v6.5M6 17a1.9 1.9 0 1 0 .01 0M17.5 17a1.9 1.9 0 1 0 .01 0M2 6.5 5 14h8l2-5-4-4.5z" />
    </NavIconBase>
  );
}
