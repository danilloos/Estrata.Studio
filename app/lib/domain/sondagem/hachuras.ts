/**
 * Nomes de hachura que o desenho do perfil conhece (§Sondagens §3.6). Lista pura, sem React:
 * a validação do servidor (admin de unidades) e o seletor do editor leem daqui; os `<pattern>`
 * SVG vivem em `app/(operacao)/sondagens/hachuras.tsx`, tipados por esta lista.
 * Sem hachura (null) = só a cor da unidade.
 */
export const NOMES_HACHURA = ["pontos", "cruzado", "ondas", "tracos", "diagonal", "diagonal_dupla", "tijolo"] as const;
export type NomeHachura = (typeof NOMES_HACHURA)[number];

export function ehNomeHachura(v: string): v is NomeHachura {
  return (NOMES_HACHURA as readonly string[]).includes(v);
}
