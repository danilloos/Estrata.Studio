import { NavIconBase, type NavIconProps } from "./nav/NavIconBase";

/**
 * Sinais pequenos de interface (seta, conferido, alerta), no traço da biblioteca.
 * Substituem caracteres soltos, que mudam de desenho conforme a fonte do aparelho.
 * Origem: Lucide (chevron-right, check, triangle-alert, octagon-alert), ISC.
 */
const GIRO = { direita: 0, baixo: 90, esquerda: 180, cima: 270 } as const;

export function SetaIcon({ para = "direita", ...props }: NavIconProps & { para?: keyof typeof GIRO }) {
  return (
    <NavIconBase width={16} height={16} strokeWidth={2.25} {...props}>
      <path d="m9 18 6-6-6-6" transform={`rotate(${GIRO[para]} 12 12)`} />
    </NavIconBase>
  );
}

export function ConfereIcon(props: NavIconProps) {
  return (
    <NavIconBase width={16} height={16} strokeWidth={2.25} {...props}>
      <path d="M20 6 9 17l-5-5" />
    </NavIconBase>
  );
}

/** Erro/bloqueio: octógono (Lucide octagon-alert), distinto do triângulo de atenção. */
export function ErroIcon(props: NavIconProps) {
  return (
    <NavIconBase width={20} height={20} strokeWidth={2} {...props}>
      <path d="M12 16h.01" />
      <path d="M12 8v4" />
      <path d="M15.312 2a2 2 0 0 1 1.414.586l4.688 4.688A2 2 0 0 1 22 8.688v6.624a2 2 0 0 1-.586 1.414l-4.688 4.688a2 2 0 0 1-1.414.586H8.688a2 2 0 0 1-1.414-.586l-4.688-4.688A2 2 0 0 1 2 15.312V8.688a2 2 0 0 1 .586-1.414l4.688-4.688A2 2 0 0 1 8.688 2z" />
    </NavIconBase>
  );
}

export function AlertaIcon(props: NavIconProps) {
  return (
    <NavIconBase width={20} height={20} strokeWidth={2} {...props}>
      <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" />
      <path d="M12 9v4" />
      <path d="M12 17h.01" />
    </NavIconBase>
  );
}
