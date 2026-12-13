/**
 * Dashboard geral do cliente (T-210, SPECS §Home-Obras §14 D3/D4): contas
 * puras sobre as obras já carregadas para `/obras` e as contagens de fichas.
 */
import { contarPorSituacao, type ObraEscolha, type SituacaoObra } from "./escolha";

export interface ContagemFichas { projeto_id: string; total: number; reprovadas: number; abertas: number }

export interface LinhaConcessao {
  projeto_id: string;
  nome: string;
  obras: number;
  porSituacao: Record<SituacaoObra, number>;
  fichas: number;
  /** Fichas reprovadas. */
  naoConformidades: number;
  /** Fichas em rascunho, coleta ou ensaio — mesma conta do card de pendências de `/qualidade`. */
  pendencias: number;
}

export type Totais = Omit<LinhaConcessao, "projeto_id" | "nome">;

const SEM_TIPO = "Sem tipo";
const ptBR = (a: string, b: string) => a.localeCompare(b, "pt-BR");

export function contarPorTipo(obras: ObraEscolha[]): { tipo: string; n: number }[] {
  const n = new Map<string, number>();
  for (const o of obras) {
    const tipo = o.tipo_rotulo ?? SEM_TIPO;
    n.set(tipo, (n.get(tipo) ?? 0) + 1);
  }
  return [...n].map(([tipo, c]) => ({ tipo, n: c })).sort((a, b) => b.n - a.n || ptBR(a.tipo, b.tipo));
}

export function resumoPorConcessao(obras: ObraEscolha[], fichas: ContagemFichas[]): LinhaConcessao[] {
  const porProjeto = new Map<string, ObraEscolha[]>();
  for (const o of obras) porProjeto.set(o.projeto_id, [...(porProjeto.get(o.projeto_id) ?? []), o]);
  const fichasDe = new Map(fichas.map((f) => [f.projeto_id, f]));
  return [...porProjeto].map(([projeto_id, lista]) => {
    const f = fichasDe.get(projeto_id);
    return {
      projeto_id,
      nome: lista[0].projeto_nome,
      obras: lista.length,
      porSituacao: contarPorSituacao(lista),
      fichas: f?.total ?? 0,
      naoConformidades: f?.reprovadas ?? 0,
      pendencias: f?.abertas ?? 0,
    };
  }).sort((a, b) => ptBR(a.nome, b.nome));
}

export function totais(linhas: LinhaConcessao[]): Totais {
  return linhas.reduce<Totais>(
    (t, l) => ({
      obras: t.obras + l.obras,
      porSituacao: {
        ativo: t.porSituacao.ativo + l.porSituacao.ativo,
        pausado: t.porSituacao.pausado + l.porSituacao.pausado,
        encerrado: t.porSituacao.encerrado + l.porSituacao.encerrado,
      },
      fichas: t.fichas + l.fichas,
      naoConformidades: t.naoConformidades + l.naoConformidades,
      pendencias: t.pendencias + l.pendencias,
    }),
    { obras: 0, porSituacao: { ativo: 0, pausado: 0, encerrado: 0 }, fichas: 0, naoConformidades: 0, pendencias: 0 },
  );
}
