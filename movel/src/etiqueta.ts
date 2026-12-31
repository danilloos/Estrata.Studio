/** O que vai na etiqueta impressa pelo celular e as frases da impressora. Sem tela e sem Bluetooth. */
import { formatKm } from "@/lib/domain/format";
import { lerKm } from "@/lib/domain/malha/numeros";
import { FAIXA_ROTULO, SENTIDO_ROTULO, valorQr } from "@/lib/domain/testemunho/reserva";
import type { EtiquetaImpressa } from "./nativo/NativeImpressora";
import { ou } from "./registro";
import { diaHoraBrasilia } from "./tema";
import { codigoDaPeca, type FormTestemunho } from "./testemunho";

const campo = (rotulo: string, valor: string | null | undefined, grande = false) => ({ rotulo, valor: valor || null, grande });

/**
 * Etiqueta do testemunho. Antes de o registro chegar ao sistema, o QR leva o código do celular, que o recebimento do laboratório
 * aceita. Depois, a segunda via leva o definitivo, com o do celular embaixo.
 */
export function etiquetaDoTestemunho(f: FormTestemunho, definitivo: string | null, concessionaria: string): EtiquetaImpressa {
  const naPeca = codigoDaPeca(f);
  const codigo = definitivo ?? naPeca;
  const km = lerKm(f.km);
  const provisorio = f.etiqueta !== "reservada" && codigo === naPeca;
  return {
    codigo,
    tipo: "Testemunho\nde pista",
    qr: valorQr(codigo),
    concessionaria,
    campos: [
      campo("Rodovia", f.rodovia, true),
      campo("Km", km === null ? null : formatKm(km), true),
      campo("Sentido", SENTIDO_ROTULO[f.pavSentido]),
    ],
    pe: [
      campo("Faixa", FAIXA_ROTULO[f.pavFaixa]),
      campo("Data", ou(f.extraidoEm) && diaHoraBrasilia(f.extraidoEm).slice(0, 10)),
      provisorio ? campo("Cód. do sistema", null) : campo("Cód. do aparelho", codigo === naPeca ? null : naPeca),
    ],
  };
}

/** Para conferir a impressora, o papel e a leitura do QR. O QR não abre nada. */
export const etiquetaDeTeste = (concessionaria: string): EtiquetaImpressa => ({
  codigo: "TESTE",
  tipo: "Etiqueta\nde teste",
  qr: "TESTE",
  concessionaria,
  campos: [campo("Rodovia", "BR-000/UF", true), campo("Km", "000+000", true), campo("Sentido", "Crescente")],
  pe: [campo("Faixa", "Faixa 1"), campo("Data", null), campo("Teste", "não colar em peça")],
});

const FALHAS: Readonly<Record<string, string>> = {
  SEM_BLUETOOTH: "Este celular não tem Bluetooth.",
  DESLIGADO: "O Bluetooth do celular está desligado. Ligue e tente de novo.",
  PERMISSAO: "Sem permissão para usar o Bluetooth. Libere \"Dispositivos por perto\" nas configurações do celular.",
  CONEXAO: "A impressora não respondeu. Confira se ela está ligada, com carga e perto do celular, e tente de novo.",
  TAMPA: "A tampa da impressora está aberta. Feche e tente de novo.",
  SEM_PAPEL: "A impressora está sem papel. Troque a bobina e tente de novo.",
};

export function falhaDaImpressora(e: unknown): string {
  const codigo = e instanceof Object && "code" in e ? String(e.code) : "";
  return FALHAS[codigo] ?? "A impressão falhou. Confira a impressora e tente de novo.";
}

export interface Impressora {
  nome: string;
  endereco: string;
}

/** A escolhida fica no cofre do aparelho e vale para todas as pessoas que o usam. */
export function lerImpressora(guardado: string | null): Impressora | null {
  try {
    const v: unknown = JSON.parse(guardado ?? "null");
    if (v instanceof Object && "nome" in v && "endereco" in v && typeof v.nome === "string" && typeof v.endereco === "string")
      return { nome: v.nome, endereco: v.endereco };
  } catch {
    // Valor estragado: a pessoa escolhe de novo.
  }
  return null;
}
