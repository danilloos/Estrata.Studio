import type { SVGProps } from "react";

export type NavIconProps = SVGProps<SVGSVGElement>;

/**
 * Base dos ícones (DESIGN.md §Ícones): grade 24x24, traço único de 1,75 em canto vivo, cor do texto.
 * `cheio` é a única parte preenchida: o que o sistema registra ou mede. Sinal simples não tem.
 * `aria-hidden` vem ligado porque o ícone fica ao lado do rótulo.
 */
export function NavIconBase({ children, cheio, ...props }: NavIconProps & { cheio?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={24}
      height={24}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="square"
      strokeLinejoin="miter"
      aria-hidden="true"
      {...props}
    >
      {cheio ? <path data-cheio d={cheio} fill="currentColor" fillRule="evenodd" stroke="none" /> : null}
      {children}
    </svg>
  );
}
