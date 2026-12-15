import { avaliarNumero, declaracoesNumericas } from "@/lib/domain/ficha_catalogo/_faixas";
import type { FichaSpec } from "@/lib/domain/ficha_catalogo/_types";

/**
 * Faixas de plausibilidade no servidor, para TODO campo numérico digitável da ficha:
 * atributo, resultado bruto, coluna de tabela de registros e célula de tabela.
 *
 *   - `erros`: valor impossível. O chamador recusa a gravação.
 *   - `avisos`: fora do usual. Grava; a tela já mostra o aviso ao lado do campo.
 *   - `herdados`: valor impossível que JÁ estava salvo na mesma posição e não foi alterado.
 *     Não impede salvar os outros campos (ficha antiga continua abrindo e editando); a tela
 *     o mostra como erro até alguém corrigir.
 *
 * "Mudou" = o valor da posição (`A:nome`, `R:nome`, `L:registros[i].coluna`, `C9:...`, `CR:...`)
 * difere do valor salvo na MESMA posição. Posição sem valor salvo conta como mudada.
 * Limite conhecido: apagar uma linha de registro desloca as de baixo; um valor ruim antigo que
 * mudou de índice passa a contar como alterado e precisa ser corrigido.
 */

export interface OcorrenciaFaixa {
  readonly chave: string;
  readonly posicao: string;
  readonly rotulo: string;
  readonly mensagem: string;
}

export interface ResultadoFaixas {
  readonly erros: OcorrenciaFaixa[];
  readonly avisos: OcorrenciaFaixa[];
  readonly herdados: OcorrenciaFaixa[];
}

export interface CorpoFicha {
  readonly atributos: Readonly<Record<string, unknown>>;
  readonly resultadoBruto: Readonly<Record<string, unknown>>;
}

function igual(a: unknown, b: unknown): boolean {
  return typeof a === typeof b ? a === b : Number(a) === Number(b);
}

export function validarFaixasFicha(
  spec: FichaSpec,
  corpo: CorpoFicha,
  anterior?: CorpoFicha | null
): ResultadoFaixas {
  const decls = declaracoesNumericas(spec);
  const salvo = new Map<string, unknown>();
  if (anterior) {
    for (const d of decls) {
      for (const v of d.valores(anterior.atributos, anterior.resultadoBruto)) {
        salvo.set(v.posicao, v.valor);
      }
    }
  }

  const erros: OcorrenciaFaixa[] = [];
  const avisos: OcorrenciaFaixa[] = [];
  const herdados: OcorrenciaFaixa[] = [];
  for (const d of decls) {
    for (const { posicao, valor } of d.valores(corpo.atributos, corpo.resultadoBruto)) {
      const av = avaliarNumero(valor, d.limites);
      if (av.estado === "ok") continue;
      const oc = { chave: d.chave, posicao, rotulo: d.rotulo, mensagem: av.mensagem };
      if (av.estado === "aviso") avisos.push(oc);
      else if (salvo.has(posicao) && igual(salvo.get(posicao), valor)) herdados.push(oc);
      else erros.push(oc);
    }
  }
  return { erros, avisos, herdados };
}
