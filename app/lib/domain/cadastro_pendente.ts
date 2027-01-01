/**
 * Cadastros que faltam e travam o trabalho (0260): o texto de cada um e o atalho para resolver. Quem é afetado e quem
 * resolve vem do banco (`cadastros_pendentes`).
 */

/** Na ordem do banco; `lib/__tests__/cadastro_pendente_paridade_sql.test.ts` confere. */
export const TIPOS_CADASTRO = [
  "pessoa_sem_laboratorio",
  "nenhum_laboratorio",
  "sem_laboratorio",
  "sem_responsavel",
  "sem_trecho",
  "sem_etapa",
  "sem_usina",
  "usina_sem_codigo",
  "sem_mistura",
  "sem_termometro",
  "sem_empreiteira",
] as const;

export type TipoCadastro = (typeof TIPOS_CADASTRO)[number];

export interface CadastroPendente {
  tipo: TipoCadastro;
  /** Os registros incompletos (laboratórios, usinas, obras), quando há. */
  itens: { id: string; nome: string }[];
  posso_resolver: boolean;
  /** Nomes de quem resolve. */
  resolvem: string[];
}

export interface DescricaoCadastro {
  falta: string;
  efeito: string;
  links: { href: string; texto: string }[];
}

const MAX_NOMES = 3;

/** "A, B e C"; acima de três, "A, B, C e mais 2". */
export function nomes(lista: readonly string[], ligacao: "e" | "ou" = "e"): string {
  if (lista.length > MAX_NOMES) return `${lista.slice(0, MAX_NOMES).join(", ")} e mais ${lista.length - MAX_NOMES}`;
  return lista.length < 2 ? (lista[0] ?? "") : `${lista.slice(0, -1).join(", ")} ${ligacao} ${lista.at(-1)}`;
}

const SEM_LAUDO = "ninguém assina o laudo, a ficha não é validada e o PDF não sai.";

/** `obraId` nulo = pessoa do laboratório, que não tem obra ativa. */
export function descreverCadastro({ tipo, itens }: Pick<CadastroPendente, "tipo" | "itens">, obraId: string | null): DescricaoCadastro {
  const doItem = itens.map((i) => i.nome);
  const obra = [{ href: obraId ? `/admin/obras/${obraId}` : "/admin/obras", texto: "Abrir o cadastro da obra" }];
  switch (tipo) {
    case "pessoa_sem_laboratorio":
      return {
        falta: "Seu usuário ainda não tem laboratório.",
        efeito: "Sem ele, as amostras e os envios não aparecem para você.",
        links: [{ href: "/admin/usuarios", texto: "Abrir os usuários" }],
      };
    case "nenhum_laboratorio":
      return {
        falta: "Não há laboratório ativo no cadastro.",
        efeito: "Sem ele, a amostra não tem destino e ninguém assina o laudo.",
        links: [{ href: "/laboratorios", texto: "Abrir os laboratórios" }],
      };
    case "sem_laboratorio":
      return {
        falta:
          itens.length === 0
            ? "Falta ligar um laboratório a esta obra."
            : itens.length === 1
              ? `Falta ligar um laboratório à obra ${doItem[0]}.`
              : `Falta ligar um laboratório a ${itens.length} obras: ${nomes(doItem)}.`,
        efeito: `Sem ele, ${SEM_LAUDO}`,
        links: [{ href: "/laboratorios", texto: "Abrir os laboratórios" }],
      };
    case "sem_responsavel":
      return {
        falta: `Falta marcar o laboratorista responsável em ${nomes(doItem, "ou")}.`,
        efeito: `Sem ele, ${SEM_LAUDO}`,
        links: itens.map((l) => ({ href: `/laboratorios/${l.id}`, texto: `Abrir o cadastro de ${l.nome}` })),
      };
    case "sem_trecho":
      return { falta: "Esta obra ainda não tem trecho.", efeito: "Sem trecho, o escritório não cria ficha de ensaio.", links: obra };
    case "sem_etapa":
      return { falta: "Esta obra ainda não tem etapa.", efeito: "Sem etapa, o escritório não cria ficha de ensaio.", links: obra };
    case "sem_usina":
      return {
        falta: "Esta obra ainda não tem usina.",
        efeito: "Sem usina, não se abre lote nem se registra saída de carga.",
        links: [{ href: "/usinas", texto: "Abrir as usinas" }],
      };
    case "usina_sem_codigo":
      return {
        falta: `Falta o código da usina ${nomes(doItem)}.`,
        efeito: "Sem o código, a usina não abre lote.",
        links: [{ href: "/usinas", texto: "Abrir as usinas" }],
      };
    case "sem_mistura":
      return {
        falta: "Não há mistura (traço) aprovada nesta concessão.",
        efeito: "Sem ela, a usina não abre lote.",
        links: [{ href: "/estudos", texto: "Abrir os estudos" }],
      };
    case "sem_termometro":
      return {
        falta: "Não há termômetro com a calibração em dia.",
        efeito: "Sem ele, não se registra saída nem descarga de carga.",
        links: [{ href: "/equipamentos", texto: "Abrir os equipamentos" }],
      };
    case "sem_empreiteira":
      return {
        falta: "Esta obra ainda não tem empreiteira habilitada.",
        efeito: "Sem ela, não se cadastra caminhão nem período de produção.",
        links: [{ href: "/empreiteiras", texto: "Abrir as empreiteiras" }],
      };
  }
}
