import { NavIconBase, type NavIconProps } from "./nav/NavIconBase";

/**
 * Sinais pequenos de interface (seta, conferido, alerta), no traço da biblioteca.
 * Substituem caracteres soltos, que mudam de desenho conforme a fonte do aparelho.
 * Desenho próprio.
 */
const GIRO = { direita: 0, baixo: 90, esquerda: 180, cima: 270 } as const;

export function SetaIcon({ para = "direita", ...props }: NavIconProps & { para?: keyof typeof GIRO }) {
  return (
    <NavIconBase width={16} height={16} strokeWidth={2.25} {...props}>
      <path d="M8.5 5l7 7-7 7" transform={`rotate(${GIRO[para]} 12 12)`} />
    </NavIconBase>
  );
}

export function ConfereIcon(props: NavIconProps) {
  return (
    <NavIconBase width={16} height={16} strokeWidth={2.25} {...props}>
      <path d="M4 12.5 9.5 18 20 6.5" />
    </NavIconBase>
  );
}

/** Erro/bloqueio: octógono da placa de parada, distinto do triângulo de atenção. */
export function ErroIcon(props: NavIconProps) {
  return (
    <NavIconBase width={20} height={20} cheio="M10.9 7h2.2v6.2h-2.2zM10.9 14.8h2.2V17h-2.2z" {...props}>
      <path d="M8.3 3h7.4L21 8.3v7.4L15.7 21H8.3L3 15.7V8.3z" />
    </NavIconBase>
  );
}

export function AlertaIcon(props: NavIconProps) {
  return (
    <NavIconBase width={20} height={20} cheio="M10.9 9h2.2v5.6h-2.2zM10.9 16h2.2v2.2h-2.2z" {...props}>
      <path d="M12 3.5 21.5 20.5h-19z" />
    </NavIconBase>
  );
}
