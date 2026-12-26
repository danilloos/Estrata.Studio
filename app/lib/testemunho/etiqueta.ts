import { formatDate, formatKm } from "@/lib/domain/format";
import { FAIXA_ROTULO, SENTIDO_ROTULO, valorQr } from "@/lib/domain/testemunho/reserva";

/** O que a etiqueta de 60 × 40 mm mostra. `null` = linha em branco para escrever à mão. */
export interface EtiquetaDados {
  codigo: string;
  qr: string;
  /** Nome do cliente no sistema; `null` = não sai na etiqueta. */
  concessionaria: string | null;
  rodovia: string | null;
  /** Rodovias com quadradinho para marcar no campo; vazio quando a rodovia já é conhecida ou não cabe. */
  rodoviasMarcar: readonly string[];
  km: string | null;
  sentido: string | null;
  faixa: string | null;
  data: string | null;
}

/** De quem é o código reservado: a concessionária e as rodovias da concessão. */
export interface OrigemReserva {
  concessionaria: string | null;
  rodovias: readonly string[];
}

/** Quantas rodovias cabem na etiqueta (duas linhas de duas). */
const MAX_RODOVIAS_MARCAR = 4;

/**
 * Etiqueta reservada antes do campo: km, sentido, faixa e data ainda não existem. A rodovia também não se sabe: com uma
 * só sai impressa, com 2 a 4 saem para marcar, sem malha ou com mais que isso fica a linha para escrever.
 */
export function etiquetaReservada(codigo: string, { concessionaria, rodovias }: OrigemReserva): EtiquetaDados {
  return {
    codigo,
    qr: valorQr(codigo),
    concessionaria,
    rodovia: rodovias.length === 1 ? rodovias[0] : null,
    rodoviasMarcar: rodovias.length > 1 && rodovias.length <= MAX_RODOVIAS_MARCAR ? rodovias : [],
    km: null,
    sentido: null,
    faixa: null,
    data: null,
  };
}

export interface TestemunhoCadastrado {
  codigo: string;
  concessionaria: string | null;
  rodovia: string | null;
  km: number | null;
  pav_sentido: string | null;
  pav_faixa: string | null;
  data: string | null;
}

/** Etiqueta de testemunho já cadastrado (reimpressão): sai preenchida com o que o cadastro tem. */
export function etiquetaCadastrada(t: TestemunhoCadastrado): EtiquetaDados {
  return {
    codigo: t.codigo,
    qr: valorQr(t.codigo),
    concessionaria: t.concessionaria,
    rodovia: t.rodovia,
    rodoviasMarcar: [],
    km: t.km === null ? null : formatKm(t.km),
    sentido: (t.pav_sentido && SENTIDO_ROTULO[t.pav_sentido]) || null,
    faixa: (t.pav_faixa && FAIXA_ROTULO[t.pav_faixa]) || null,
    data: formatDate(t.data),
  };
}
