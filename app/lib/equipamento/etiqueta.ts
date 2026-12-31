import { formatDate } from "@/lib/domain/format";
import type { EquipamentoDetalheRow } from "./schema";

/** O que a etiqueta de 60 × 40 mm mostra. `null` = linha em branco para escrever à mão; marca `null` não sai. */
export interface EtiquetaEquipamentoDados {
  codigo: string;
  qr: string;
  concessionaria: string | null;
  descricao: string;
  marca: string | null;
  certificado: string | null;
  calibradoEm: string | null;
  validoAte: string | null;
}

export function etiquetaEquipamento({ equipamento: e, concessionaria, urlBase }: {
  equipamento: Pick<EquipamentoDetalheRow, "id" | "codigo" | "descricao" | "marca" | "numero_certificado" | "data_calibracao" | "data_validade">;
  concessionaria: string | null;
  urlBase: string;
}): EtiquetaEquipamentoDados {
  return {
    codigo: e.codigo,
    // O leitor do campo (`parseEquipamentoIdentifier`) já lê este endereço: não mude o formato.
    qr: `${urlBase}/equipamentos/${e.id}`,
    concessionaria,
    descricao: e.descricao,
    marca: e.marca || null,
    certificado: e.numero_certificado || null,
    calibradoEm: formatDate(e.data_calibracao),
    validoAte: formatDate(e.data_validade),
  };
}
