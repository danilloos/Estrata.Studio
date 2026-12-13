/**
 * Estado da localização de um acesso (T-282, DECISÃO-134): provisória até o estudo de tráfego,
 * confirmada depois. Só existe em obra do tipo acesso. Paridade com o CHECK do banco em
 * `lib/__tests__/status_paridade_sql.test.ts`. Funções puras.
 */
export const LOCALIZACOES_ACESSO = ["provisoria", "confirmada"] as const;
export type LocalizacaoAcesso = (typeof LOCALIZACOES_ACESSO)[number];

export const ROTULO_LOCALIZACAO: Record<LocalizacaoAcesso, string> = {
  provisoria: "Localização provisória",
  confirmada: "Localização confirmada",
};
export const ROTULO_PROVISORIA = ROTULO_LOCALIZACAO.provisoria;

export function ehLocalizacaoAcesso(v: unknown): v is LocalizacaoAcesso {
  return LOCALIZACOES_ACESSO.includes(v as LocalizacaoAcesso);
}

const acessos = (n: number) => `${n} ${n === 1 ? "acesso" : "acessos"}`;

/**
 * Resumo de um grupo de acessos para a lista da escolha. Vazio quando não há acesso.
 * Todos provisórios ou todos confirmados: o estado vai direto; misto: "K com localização provisória".
 */
export function resumoLocalizacao(total: number, provisorios: number): string {
  if (total <= 0) return "";
  const n = acessos(total);
  if (provisorios <= 0) return `${n} · localização confirmada`;
  if (provisorios >= total) return `${n} · localização provisória`;
  return `${n} · ${provisorios} com localização provisória`;
}
