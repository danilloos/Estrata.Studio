import { avaliarNumero, declaracoesNumericas } from "@/lib/domain/ficha_catalogo/_faixas";
import type { Campo, FichaSpec } from "@/lib/domain/ficha_catalogo/_types";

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
    for (const { posicao, valor, rotulo } of d.valores(corpo.atributos, corpo.resultadoBruto)) {
      const av = avaliarNumero(valor, d.limites);
      if (av.estado === "ok") continue;
      const oc = { chave: d.chave, posicao, rotulo: rotulo ?? d.rotulo, mensagem: av.mensagem };
      if (av.estado === "aviso") avisos.push(oc);
      else if (salvo.has(posicao) && igual(salvo.get(posicao), valor)) herdados.push(oc);
      else erros.push(oc);
    }
  }
  return { erros, avisos, herdados };
}

// ----------------------------------------------------------------------------
// Chaves que a spec não declara para a parte da ficha
// ----------------------------------------------------------------------------

interface Sobra {
  readonly posicao: string;
  readonly rotulo: string;
  readonly mensagem: string;
  readonly valor: unknown;
}

const registro = (v: unknown): Record<string, unknown> | null =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

/**
 * Chaves do corpo que a spec não declara PARA AQUELA PARTE: nome inventado, campo de outra parte
 * (resultado dentro de atributos e vice-versa), coluna que a tabela de registros não tem, linha ou
 * coluna que a tabela de peneiras/réplicas não tem. Chaves `lim_*` (limite configurável, sempre
 * sobrescrito pelo servidor) ficam de fora.
 */
function sobras(spec: FichaSpec, corpo: CorpoFicha): Sobra[] {
  const out: Sobra[] = [];
  const porNome = (campos: readonly Campo[]) => new Map(campos.map((c) => [c.name, c]));
  const atrib = porNome(spec.atributos);
  const result = porNome(spec.resultado_bruto);

  const topo = (
    dado: Readonly<Record<string, unknown>>,
    proprio: Map<string, Campo>,
    outro: Map<string, Campo>,
    onde: "A" | "R",
    outraParte: string
  ) => {
    for (const [k, valor] of Object.entries(dado)) {
      if (proprio.has(k) || k.startsWith("lim_")) continue;
      const alheio = outro.get(k);
      out.push({
        posicao: `${onde}:${k}`,
        rotulo: alheio?.label ?? k,
        mensagem: alheio
          ? `este campo é ${outraParte}, não desta parte da ficha`
          : "este campo não existe nesta ficha",
        valor,
      });
    }
  };
  topo(corpo.atributos, atrib, result, "A", "do resultado do ensaio");
  topo(corpo.resultadoBruto, result, atrib, "R", "do cabeçalho (atributos)");

  for (const campo of spec.resultado_bruto) {
    const v = corpo.resultadoBruto[campo.name];
    if (campo.tipo === "table_log_rows" && campo.logRowsConfig && Array.isArray(v)) {
      const colunas = new Set(campo.logRowsConfig.colunas.map((c) => c.name));
      v.forEach((linha, i) => {
        for (const [k, valor] of Object.entries(registro(linha) ?? {})) {
          if (colunas.has(k)) continue;
          out.push({
            posicao: `L:${campo.name}[${i}].${k}`,
            rotulo: `${campo.label} — linha ${i + 1}`,
            mensagem: `a coluna "${k}" não existe nesta tabela`,
            valor,
          });
        }
      });
    } else if (campo.tableConfig && campo.tipo === "table_9peneiras") {
      const fonte = campo.tableConfig.sourceField ?? "retida_acumulada";
      const linhas = new Set(campo.tableConfig.rows);
      for (const [k, valor] of Object.entries(registro(registro(v)?.[fonte]) ?? {})) {
        if (linhas.has(k)) continue;
        out.push({
          posicao: `C9:${campo.name}.${k}`,
          rotulo: campo.label,
          mensagem: `a linha "${k}" não existe nesta tabela`,
          valor,
        });
      }
    } else if (campo.tableConfig && campo.tipo === "table_replicates") {
      const tc = campo.tableConfig;
      const colunas = new Set(tc.cols ?? []);
      const linhas = new Set(tc.rows);
      const valores = registro(registro(v)?.[tc.sourceField ?? "values"]) ?? {};
      for (const [col, celulas] of Object.entries(valores)) {
        if (!colunas.has(col)) {
          out.push({
            posicao: `CR:${campo.name}.${col}`,
            rotulo: campo.label,
            mensagem: `a coluna "${col}" não existe nesta tabela`,
            valor: celulas,
          });
          continue;
        }
        for (const [row, valor] of Object.entries(registro(celulas) ?? {})) {
          if (linhas.has(row)) continue;
          out.push({
            posicao: `CR:${campo.name}.${col}.${row}`,
            rotulo: campo.label,
            mensagem: `a linha "${row}" não existe nesta tabela`,
            valor,
          });
        }
      }
    }
  }
  return out;
}

/**
 * Recusa chave que a spec não declara para aquela parte (atributos, resultado bruto, registros,
 * tabelas). Recusar (e não descartar em silêncio) evita que um campo de resultado contrabandeado em
 * `atributos` grave sem conferir a faixa. Chave sobrando que já estava salva, na mesma posição e com
 * o mesmo valor, é herdada: a ficha antiga continua abrindo e salvando.
 */
export function validarChavesFicha(
  spec: FichaSpec,
  corpo: CorpoFicha,
  anterior?: CorpoFicha | null
): { erros: OcorrenciaFaixa[]; herdados: OcorrenciaFaixa[] } {
  const salvas = new Map((anterior ? sobras(spec, anterior) : []).map((s) => [s.posicao, JSON.stringify(s.valor)]));
  const erros: OcorrenciaFaixa[] = [];
  const herdados: OcorrenciaFaixa[] = [];
  for (const s of sobras(spec, corpo)) {
    const oc = { chave: s.posicao, posicao: s.posicao, rotulo: s.rotulo, mensagem: s.mensagem };
    if (salvas.get(s.posicao) === JSON.stringify(s.valor)) herdados.push(oc);
    else erros.push(oc);
  }
  return { erros, herdados };
}
