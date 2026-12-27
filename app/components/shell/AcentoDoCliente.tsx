import { cssDoAcento } from "@/lib/theme/acento";

/**
 * Cor do cliente (DECISÃO-390) escrita na raiz da página, e não num contêiner: janelas e menus
 * flutuantes são desenhados fora da árvore da tela. Sem cor própria, vale a paleta de `globals.css`.
 */
export function AcentoDoCliente({ cor }: { cor: string | null }) {
  const css = cssDoAcento(cor);
  return css ? <style data-acento-cliente>{css}</style> : null;
}
