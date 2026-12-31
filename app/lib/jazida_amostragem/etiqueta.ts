import { formatDate, formatDecimalAte } from "@/lib/domain/format";
import type { AmostraDeJazida } from "./queries";
import { calcularGuardarAte } from "./schema";

/** O que a etiqueta de 60 × 40 mm mostra. `null` em lacre e quantidade = linha em branco para escrever à mão. */
export interface EtiquetaAmostraJazidaDados {
  codigo: string;
  qr: string;
  concessionaria: string | null;
  /** Só a contraprova tem data de guarda. */
  guardarAte: string | null;
  lacre: string | null;
  quantidade: string | null;
  jazida: string;
  ponto: string;
  coletadaEm: string | null;
}

export function etiquetaAmostraJazida({ amostra: a, concessionaria, urlBase }: { amostra: AmostraDeJazida; concessionaria: string | null; urlBase: string }): EtiquetaAmostraJazidaDados {
  return {
    codigo: a.codigo,
    qr: `${urlBase}/amostras/${a.id}`,
    concessionaria,
    guardarAte: a.finalidade === "contraprova" ? formatDate(calcularGuardarAte(a.data_coleta)) : null,
    lacre: a.numero_lacre || null,
    quantidade: a.massa_kg === null ? null : `${formatDecimalAte(Number(a.massa_kg), 3)} kg`,
    jazida: a.jazida,
    ponto: a.ponto,
    coletadaEm: formatDate(a.data_coleta),
  };
}
