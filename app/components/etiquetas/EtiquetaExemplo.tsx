import { EtiquetaAmostra } from "@/components/amostra/EtiquetaAmostra";
import { CSS_ETIQUETA_CONCRETO, EtiquetaConcreto } from "@/components/concreto/EtiquetaConcreto";
import { EtiquetaEquipamento } from "@/components/equipamento/EtiquetaEquipamento";
import { EtiquetaAmostraJazida } from "@/components/jazida/EtiquetaAmostraJazida";
import { CSS_ETIQUETA, CSS_ETIQUETA_BASE, EtiquetaTestemunho } from "@/components/testemunho/EtiquetaTestemunho";
import { etiquetaCilindro } from "@/lib/domain/concreto/moldagem";
import { etiquetaEquipamento } from "@/lib/equipamento/etiqueta";
import type { ModeloEtiqueta } from "@/lib/etiquetas/modelos";
import { etiquetaAmostraJazida } from "@/lib/jazida_amostragem/etiqueta";
import { etiquetaReservada } from "@/lib/testemunho/etiqueta";

/** Para tela comum e folha A4. */
export const CSS_EXEMPLO = CSS_ETIQUETA_BASE + CSS_ETIQUETA_CONCRETO;
/** Para a página que imprime no papel da etiqueta. */
export const CSS_EXEMPLO_IMPRESSAO = CSS_ETIQUETA + CSS_ETIQUETA_CONCRETO;

const ID = "00000000-0000-4000-8000-000000000000";

/**
 * Etiqueta de teste, desenhada pelos mesmos componentes da real, com dados inventados e código TESTE. O QR de endereço abre o
 * catálogo e tem o tamanho do real, para o teste de leitura valer.
 */
export function EtiquetaExemplo({ modelo, concessionaria, urlBase }: { modelo: ModeloEtiqueta["id"]; concessionaria: string | null; urlBase: string }) {
  const qr = `${urlBase}/etiquetas?teste=${ID}`;
  switch (modelo) {
    case "testemunho":
      return <EtiquetaTestemunho etiqueta={etiquetaReservada("CPA-TESTE", { concessionaria, rodovias: [] })} />;
    case "concreto": {
      const e = etiquetaCilindro({
        moldagem: { id: ID, codigo: "CPC-TESTE", peca_concretada: "Peça de teste", data_moldagem: "2026-01-05", fck_mpa: 30, nota_fiscal: "NF 0000" },
        cilindro: { numero: 1, idade_prevista_dias: 28, data_prevista_rompimento: "2026-02-02" },
        concessionaria,
        obra: "Obra de teste",
        urlBase,
      });
      return <EtiquetaConcreto etiqueta={{ ...e, qr }} />;
    }
    case "amostra":
      return (
        <EtiquetaAmostra
          concessionaria={concessionaria}
          amostra={{ codigo: "AM-TESTE", material: "mistura", origem: "pista", local: "Local de teste", massaKg: 12.5, colhidaEm: "2026-01-05T14:05:00Z" }}
        />
      );
    case "equipamento": {
      const e = etiquetaEquipamento({
        equipamento: { id: ID, codigo: "EQ-TESTE", descricao: "Equipamento de teste", marca: null, numero_certificado: "0000/26", data_calibracao: "2026-01-05", data_validade: "2027-01-05" },
        concessionaria,
        urlBase,
      });
      return <EtiquetaEquipamento etiqueta={{ ...e, qr }} />;
    }
    case "jazida": {
      const e = etiquetaAmostraJazida({
        amostra: { id: ID, codigo: "AM-TESTE", massa_kg: 65, numero_lacre: "0000", finalidade: "contraprova", data_coleta: "2026-01-05", jazidaId: ID, jazida: "Jazida de teste", ponto: "PC-01" },
        concessionaria,
        urlBase,
      });
      return <EtiquetaAmostraJazida etiqueta={{ ...e, qr }} />;
    }
  }
}
