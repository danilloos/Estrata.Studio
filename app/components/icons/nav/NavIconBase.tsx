import type { SVGProps } from "react";

export type NavIconProps = SVGProps<SVGSVGElement>;

/**
 * Base dos ícones do menu (T-275, §Menu-Perfil §6): grade 24x24, traço único
 * de 1,75, pontas e junções redondas, sem preenchimento, cor do texto.
 * `aria-hidden` vem ligado porque o ícone fica ao lado do rótulo.
 */
export function NavIconBase({ children, ...props }: NavIconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={24}
      height={24}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {children}
    </svg>
  );
}
