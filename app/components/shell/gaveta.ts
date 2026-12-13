/** Gaveta do celular (T-275 M4): números do gesto de fechar, em um lugar só. */
export const GAVETA_LARGURA = 246;
/** Arrastar além disto (px) fecha (SPECS §Menu-Perfil §7). */
export const GAVETA_DISTANCIA_FECHAR = 80;
/** Projeção do gesto à frente (s): um flick curto e rápido chega longe. */
const PROJECAO_S = 0.2;

/**
 * Decide, ao soltar a gaveta, se ela fecha ou volta. `deslocamento` e
 * `velocidade` são do eixo x (negativo = para a esquerda). Fecha quando a
 * posição projetada com a velocidade de soltura passa do limiar, ou seja,
 * arrasto longo ou flick rápido.
 */
export function decideGaveta(args: {
  deslocamento: number;
  velocidade: number;
  largura: number;
}): "fechar" | "ficar" {
  const projetado = args.deslocamento + args.velocidade * PROJECAO_S;
  const limiar = Math.min(GAVETA_DISTANCIA_FECHAR, args.largura / 2);
  return projetado <= -limiar ? "fechar" : "ficar";
}
