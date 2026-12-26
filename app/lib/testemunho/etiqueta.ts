import { formatDate, formatKm } from "@/lib/domain/format";
import { FAIXA_ROTULO, SENTIDO_ROTULO, valorQr } from "@/lib/domain/testemunho/reserva";

/** O que a etiqueta de 60 × 40 mm mostra. `null` = linha em branco para escrever à mão. */
export interface EtiquetaDados {
  codigo: string;
  qr: string;
  km: string | null;
  sentido: string | null;
  faixa: string | null;
  data: string | null;
}

/** Etiqueta reservada antes do campo: km, sentido, faixa e data ainda não existem. */
export function etiquetaReservada(codigo: string): EtiquetaDados {
  return { codigo, qr: valorQr(codigo), km: null, sentido: null, faixa: null, data: null };
}

export interface TestemunhoCadastrado {
  codigo: string;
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
    km: t.km === null ? null : formatKm(t.km),
    sentido: (t.pav_sentido && SENTIDO_ROTULO[t.pav_sentido]) || null,
    faixa: (t.pav_faixa && FAIXA_ROTULO[t.pav_faixa]) || null,
    data: formatDate(t.data),
  };
}
