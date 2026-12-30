import { mensagemErroBanco, type ErroBancoEntrada } from "@/lib/db/erro";

/**
 * Recusas da migration 0254. As frases já são escritas no banco para quem usa a tela: aqui só se confere que a mensagem é uma
 * delas (paridade em `lib/__tests__/amostra_paridade_sql.test.ts`). Qualquer outro erro vira frase nossa, sem texto do Postgres.
 */
export const FRASES_AMOSTRA = [
  "Escolha o material e onde a amostra foi colhida.",
  "Informe o caminhão, o km ou a pilha",
  "Informe a quantidade em kg",
  "A data da coleta não pode ser futura.",
  "Escolha ao menos um ensaio",
  "Escolha um laboratório ativo do cadastro.",
  "Seu usuário ainda não está ligado a um laboratório nesta concessão.",
  "Seu papel ",
  "Só quem registrou ou o escritório corrige a amostra.",
  "Só o gestor ou o administrador ",
  "Só vão no mesmo envio",
  "Esta amostra ",
  "A amostra ",
  "O material desta amostra não serve para este ensaio.",
  "O laboratório ",
  "Informe o motivo",
  "Escolha de 1 a 200 amostras",
  "Informe quem leva as amostras",
  "A observação ",
  "A data do envio não pode ser futura.",
  "Uma das amostras já foi enviada ou recebida.",
  "Este envio já foi cancelado.",
  "Escolha como a amostra chegou.",
  "Escreva como a amostra chegou",
  "A chegada desta amostra já foi registrada.",
  "Há ficha validada com esta amostra",
  "Tire a foto da amostra",
  "Foto inválida para esta amostra.",
  "Escolha ensaiar assim mesmo ou pedir nova amostra.",
  "Escreva o motivo da decisão",
  "Esta decisão já está registrada.",
  "Ligue a ficha à amostra ensaiada antes de validar.",
] as const;

/** A frase do banco, se for recusa desta migration; senão null. */
export function fraseDaAmostra(erro: ErroBancoEntrada | null | undefined): string | null {
  const msg = erro?.message ?? "";
  return FRASES_AMOSTRA.some((inicio) => msg.startsWith(inicio)) ? msg : null;
}

export function recusaDaAmostra(erro: ErroBancoEntrada | null | undefined): string {
  if (erro?.code === "P0002") return "Registro não encontrado. Atualize a página e confira.";
  return (
    fraseDaAmostra(erro) ??
    mensagemErroBanco(erro, {
      sessao: "Entre de novo no sistema para continuar.",
      funcao_inexistente: "O registro de amostras ainda não está disponível neste banco. Peça a atualização do banco.",
      padrao: "Não foi possível gravar. Atualize a página e confira se já foi gravado antes de tentar de novo.",
    })
  );
}
