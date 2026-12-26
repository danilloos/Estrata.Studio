import { FUSO_PADRAO, OFFSET_BRASILIA } from "@/lib/domain/format";

/**
 * Extração e fechamento do furo do testemunho (migration 0225): regras puras, sem banco e sem tela.
 *
 * `extraido_em` e `tapado_em` são `timestamptz`. A tela trabalha em horário de Brasília, como o resto do sistema
 * (`OFFSET_BRASILIA` e `FUSO_PADRAO` de `lib/domain/format.ts`): o campo "data e hora" vira instante com `-03:00` e,
 * na volta, o instante é mostrado de novo em Brasília. O servidor roda em UTC e não pode virar o dia sozinho.
 */

const LOCAL = /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/;
const FOLGA_FUTURO_MS = 5 * 60_000;

export const SO_CONSULTA = "Seu papel nesta concessão é só de consulta.";

/** Motivo de reabrir um testemunho extraído (migration 0232): até 500 caracteres, obrigatório. */
export const MOTIVO_REABERTURA_MAX = 500;

/** Campo de data e hora da tela ("2026-12-24T14:30", horário de Brasília) → instante com deslocamento; inválido (inclusive dia que não existe): null. */
export function instanteDeBrasilia(local: string): string | null {
  if (!LOCAL.test(local)) return null;
  const iso = `${local}:00${OFFSET_BRASILIA}`;
  const t = Date.parse(iso);
  return Number.isNaN(t) || paraCampoLocal(new Date(t)) !== local ? null : iso;
}

/** Instante do banco → valor do campo de data e hora da tela, em Brasília. */
export function paraCampoLocal(instante: string | Date): string {
  const partes = new Intl.DateTimeFormat("en-CA", {
    timeZone: FUSO_PADRAO,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(instante));
  const v = (tipo: string) => partes.find((p) => p.type === tipo)?.value ?? "";
  return `${v("year")}-${v("month")}-${v("day")}T${v("hour")}:${v("minute")}`;
}

/** Instante → "24/12/2026 14:30", em Brasília. */
export function dataHora(instante: string): string {
  const [dia, hora] = paraCampoLocal(instante).split("T");
  const [a, m, d] = dia.split("-");
  return `${d}/${m}/${a} ${hora}`;
}

export function erroInstante(instante: string, agora: Date = new Date()): string | null {
  return Date.parse(instante) > agora.getTime() + FOLGA_FUTURO_MS ? "A data e a hora não podem estar no futuro." : null;
}

/** O fechamento do furo nunca é antes da extração (o banco também recusa: `testemunho_dado_tapado_apos_extraido`). */
export function erroFechamento(extraidoEm: string, tapadoEm: string): string | null {
  return Date.parse(tapadoEm) < Date.parse(extraidoEm)
    ? `O fechamento não pode ser antes da extração (${dataHora(extraidoEm)}).`
    : null;
}

export interface SituacaoTestemunho {
  podeEscrever: boolean;
  extraidoEm: string | null;
  tapadoEm: string | null;
  temFotoPista: boolean;
  temFotoTapamento: boolean;
}

/** Por que "Marcar como extraído" está desabilitado; null = liberado. */
export function motivoSemExtrair(s: SituacaoTestemunho): string | null {
  if (!s.podeEscrever) return SO_CONSULTA;
  if (s.extraidoEm) return "Este testemunho já foi marcado como extraído.";
  if (!s.temFotoPista) return "Anexe a foto da pista para marcar como extraído.";
  return null;
}

/** Por que "Registrar fechamento" está desabilitado; null = liberado. A foto do fechamento não trava: só avisa. */
export function motivoSemFechar(s: SituacaoTestemunho): string | null {
  if (!s.podeEscrever) return SO_CONSULTA;
  if (!s.extraidoEm) return "Marque o testemunho como extraído antes de registrar o fechamento.";
  if (s.tapadoEm) return "O fechamento do furo já foi registrado.";
  return null;
}

export function avisoFotoFechamento(s: SituacaoTestemunho): string | null {
  if (!s.extraidoEm || s.temFotoTapamento) return null;
  return "Falta a foto do fechamento do furo. Você pode registrar o fechamento assim mesmo e anexar a foto depois.";
}
