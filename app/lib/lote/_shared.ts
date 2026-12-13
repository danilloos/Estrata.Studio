import "server-only";
import { mensagemErroBanco, type ErroBancoEntrada, type MensagensErroBanco } from "@/lib/db/erro";
import { cicloDoLote, isLoteStatus, type LoteStatus } from "./status";
import type { LoteListRow } from "./schema";

/**
 * Compartilhado entre o núcleo de lote e seus sub-domínios
 * (`detalhe/` · `saida/` · `qr/`) — T-53 fatia 5.
 *
 * `normalizeListRow` está aqui porque `detalhe/normalizeDetalheRow` a
 * reaproveita para os campos base — DRY deliberado do T-16: mudança nos campos
 * da listagem propaga para o detalhe.
 */

/**
 * Normaliza a row do join (PostgREST retorna objetos singulares em arrays
 * para 1:1 joins — desconstruímos para um flat LoteListRow).
 */
export function normalizeListRow(row: unknown): LoteListRow {
  const r = row as Record<string, unknown>;
  const dosagem =
    (r.dosagem as {
      numero: string;
      tipo_ligante: string;
      teor_ligante_alvo: number;
    } | null) ?? null;
  const nf = (r.nf as { numero: string } | null) ?? null;
  const pilha = (r.pilha as { nome: string } | null) ?? null;
  const status = isLoteStatus(r.status as string)
    ? (r.status as LoteStatus)
    : "rascunho";

  return {
    id: r.id as string,
    ticket: r.ticket as string,
    data_usinagem: r.data_usinagem as string,
    quantidade_usinada_t: Number(r.quantidade_usinada_t ?? 0),
    status,
    dosagem_id: r.dosagem_id as string,
    dosagem_numero: dosagem?.numero ?? "—",
    tipo_ligante: dosagem?.tipo_ligante ?? "—",
    teor_ligante_alvo: Number(dosagem?.teor_ligante_alvo ?? 0),
    teor_ligante_aferido:
      r.teor_ligante_aferido !== null && r.teor_ligante_aferido !== undefined
        ? Number(r.teor_ligante_aferido)
        : null,
    teor_rap_aferido:
      r.teor_rap_aferido !== null && r.teor_rap_aferido !== undefined
        ? Number(r.teor_rap_aferido)
        : null,
    nfe_id: (r.nfe_id as string | null) ?? null,
    nfe_numero: nf?.numero ?? null,
    pilha_id: (r.pilha_id as string | null) ?? null,
    pilha_nome: pilha?.nome ?? null,
    observacao: (r.observacao as string | null) ?? null,
    criado_em: r.criado_em as string,
    codigo: (r.codigo as string | null | undefined) ?? null,
    usina: (r.usina as string | null | undefined) ?? null,
    ciclo: cicloDoLote((r.codigo as string | null | undefined) ?? null, (r.fechado_em as string | null | undefined) ?? null),
  };
}


/** Traduz mensagens comuns do Postgres para pt-BR amigável ao usuário. */
export function translatePgError(err: ErroBancoEntrada | null | undefined): string {
  // Só o unique do ticket tem frase própria; outro unique cai no padrão.
  const ticket = /ticket/i.test(err?.message ?? "");
  return mensagemErroBanco(err, {
    duplicado: ticket ? "Já existe um lote com este ticket nesta obra." : undefined,
    referencia: "Referência inválida (dosagem ou NF-e não existe nesta obra).",
    rls: "Acesso negado: você não tem permissão nesta obra.",
    padrao: "Falha ao salvar lote.",
  });
}
