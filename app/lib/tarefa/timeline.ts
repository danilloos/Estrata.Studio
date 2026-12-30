import { FUSO_PADRAO } from "@/lib/domain/format";
import { TAREFA_PRIORIDADE_LABEL, TAREFA_STATUS_LABEL } from "@/lib/domain/tarefa";
import type { TarefaTimelineEvent } from "./schema";

/** Linha pronta para a tela: quando (Brasília), quem e o que mudou. */
export interface LinhaTimeline {
  quando: string;
  autor: string;
  texto: string;
}

type Valor = (v: unknown) => string;

const texto: Valor = (v) => (v == null || v === "" ? "vazio" : String(v));
const data: Valor = (v) => {
  const m = typeof v === "string" ? v.match(/^(\d{4})-(\d{2})-(\d{2})/) : null;
  return m ? `${m[3]}/${m[2]}/${m[1]}` : texto(v);
};
const rotulo = (mapa: Record<string, string>): Valor => (v) =>
  typeof v === "string" && mapa[v] ? mapa[v] : texto(v);

/** Só estes campos viram frase; o resto (posição, carimbo) é ruído. */
const CAMPOS: Array<{ chave: string; nome: string; valor: Valor | null }> = [
  { chave: "titulo", nome: "Título", valor: texto },
  { chave: "descricao", nome: "Descrição", valor: null },
  { chave: "status", nome: "Status", valor: rotulo(TAREFA_STATUS_LABEL) },
  { chave: "prioridade", nome: "Prioridade", valor: rotulo(TAREFA_PRIORIDADE_LABEL) },
  { chave: "data_inicio_planejada", nome: "Início planejado", valor: data },
  { chave: "data_fim_planejada", nome: "Término planejado", valor: data },
  { chave: "data_conclusao", nome: "Conclusão", valor: data },
  { chave: "etapa_nc", nome: "Etapa da NC", valor: texto },
];

function quandoBrasilia(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d
    .toLocaleString("pt-BR", {
      timeZone: FUSO_PADRAO,
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    })
    .replace(",", "");
}

function descrever(e: TarefaTimelineEvent): string {
  if (e.acao === "INSERT") return "Tarefa criada";
  if (e.acao === "DELETE") return "Tarefa excluída";
  const antes = e.antes ?? {};
  const depois = e.depois ?? {};
  if (!antes.excluido_em && depois.excluido_em) return "Tarefa excluída";
  const mudancas: string[] = [];
  for (const c of CAMPOS) {
    if ((antes[c.chave] ?? null) === (depois[c.chave] ?? null)) continue;
    mudancas.push(
      c.valor ? `${c.nome}: ${c.valor(antes[c.chave])} → ${c.valor(depois[c.chave])}` : `${c.nome} alterada`
    );
  }
  return mudancas.length > 0 ? mudancas.join("; ") : "Tarefa atualizada";
}

/**
 * Linha do tempo da tarefa (só leitura): do mais antigo ao mais novo.
 * `nomes` = user_id → nome; sem nome vira "Sistema" (sem user_id) ou "Usuário".
 */
export function montarLinhaDoTempo(
  eventos: TarefaTimelineEvent[],
  nomes: Record<string, string> = {}
): LinhaTimeline[] {
  return [...eventos]
    .sort((a, b) => new Date(a.ts).getTime() - new Date(b.ts).getTime())
    .map((e) => ({
      quando: quandoBrasilia(e.ts),
      autor: e.user_id ? (nomes[e.user_id] ?? e.autor_nome ?? "Usuário") : "Sistema",
      texto: descrever(e),
    }));
}
