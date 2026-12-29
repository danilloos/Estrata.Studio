import "server-only";
import { lerPaginado, type ConsultaPaginavel } from "@/lib/db/paginar";
import { marcasNaoEnsaiar, type EventoTestemunho } from "@/lib/domain/testemunho/laudo";
import { linhaDoTempo, type ItemLinhaDoTempo } from "@/lib/domain/testemunho/linha_do_tempo";
import { logger } from "@/lib/logger";
import { createServerClient } from "@/lib/supabase-server";
import { lerEventos, lerNomes } from "./eventos";
import { lerRegistros, type RegistroPeca } from "./recebimento";

/**
 * Vida do testemunho, da extração ao laboratório: junta os registros que o banco guarda em tabelas separadas. Serve à linha
 * do tempo da tela e ao laudo. Qualquer leitura que falha é erro: histórico incompleto pareceria completo.
 */

const MSG_LEITURA = "Não foi possível carregar o histórico do testemunho. Atualize a página.";
const SEM_ENVIO = "sem código";

export interface EnvioDaPeca {
  id: string;
  codigo: string;
  dataEnvio: string;
  transportadoPor: string;
  laboratorio: { nome: string; municipio: string | null; uf: string | null; endereco: string | null } | null;
}

export interface HistoricoTestemunho {
  linha: ItemLinhaDoTempo[];
  /** Por camada: marca de não ensaiar em vigor. */
  naoEnsaiar: Map<string, { motivo: string; por: string; em: string }>;
  /** Envio em que o testemunho está agora. */
  envio: EnvioDaPeca | null;
  /** Último registro do laboratório no envio atual. */
  recebimento: RegistroPeca | null;
  /** Correções de profundidade, da mais antiga à mais nova. */
  correcoes: EventoTestemunho[];
  extracao: { em: string; por: string; fechadoEm: string | null; material: string | null } | null;
}

type DadoBanco = { extraido_em: string | null; extraido_por: string | null; tapado_em: string | null; tapado_por: string | null; tapamento_material: string | null };
type ReaberturaBanco = { id: string; reaberto_em: string; reaberto_por: string | null; motivo: string; extraido_em_antigo: string; tapado_em_antigo: string | null };
type RetiradaBanco = { id: string; remessa_id: string; motivo: string; por_cancelamento: boolean; retirado_por: string | null; retirado_em: string };
type RemessaBanco = { id: string; codigo: string; data_envio: string; transportado_por: string; criado_por: string | null; criado_em: string; laboratorio: EnvioDaPeca["laboratorio"] };

export async function lerHistorico(sondagemId: string): Promise<{ ok: true; historico: HistoricoTestemunho } | { ok: false; error: string }> {
  const supabase = await createServerClient();
  const falha = (err: unknown) => {
    logger.warn({ err }, "[testemunho.lerHistorico]");
    return { ok: false as const, error: MSG_LEITURA };
  };
  const daPeca = <T,>(tabela: string, colunas: string) =>
    lerPaginado<T>(() => supabase.from(tabela).select(colunas).eq("sondagem_id", sondagemId) as unknown as ConsultaPaginavel, ["id"]);

  const [dados, reaberturas, itens, retiradas, registros, eventos] = await Promise.all([
    daPeca<DadoBanco>("testemunho_dado", "id, extraido_em, extraido_por, tapado_em, tapado_por, tapamento_material"),
    daPeca<ReaberturaBanco>("testemunho_reabertura", "id, reaberto_em, reaberto_por, motivo, extraido_em_antigo, tapado_em_antigo"),
    daPeca<{ remessa_id: string }>("testemunho_remessa_item", "id, remessa_id"),
    daPeca<RetiradaBanco>("testemunho_remessa_retirada", "id, remessa_id, motivo, por_cancelamento, retirado_por, retirado_em"),
    lerRegistros(supabase, "sondagem_id", sondagemId, { fotos: false }),
    lerEventos(supabase, [sondagemId]),
  ]);
  if (!dados.ok) return falha(dados.error);
  if (!reaberturas.ok) return falha(reaberturas.error);
  if (!itens.ok) return falha(itens.error);
  if (!retiradas.ok) return falha(retiradas.error);
  if (!registros.ok) return falha(registros.error);
  if (!eventos.ok) return falha(eventos.error);

  const idsEnvios = [...new Set([...itens.rows, ...retiradas.rows].map((x) => x.remessa_id).concat(registros.registros.map((r) => r.envioId)))];
  const remessas =
    idsEnvios.length === 0
      ? { ok: true as const, rows: [] as RemessaBanco[] }
      : await lerPaginado<RemessaBanco>(
          () =>
            supabase
              .from("testemunho_remessa")
              .select("id, codigo, data_envio, transportado_por, criado_por, criado_em, laboratorio:laboratorio_id(nome, municipio, uf, endereco)")
              .in("id", idsEnvios) as unknown as ConsultaPaginavel,
          ["id"],
        );
  if (!remessas.ok) return falha(remessas.error);

  const dado = dados.rows[0] ?? null;
  const nome = await lerNomes(supabase, [
    dado?.extraido_por ?? null,
    dado?.tapado_por ?? null,
    ...reaberturas.rows.map((r) => r.reaberto_por),
    ...retiradas.rows.map((r) => r.retirado_por),
    ...remessas.rows.map((r) => r.criado_por),
    ...eventos.eventos.map((e) => e.por),
  ]);
  const remessaDe = new Map(remessas.rows.map((r) => [r.id, r]));
  const codigoDe = (id: string) => remessaDe.get(id)?.codigo ?? SEM_ENVIO;
  const comNome = eventos.eventos.map((e) => ({ ...e, por: nome(e.por) }));

  const atual = itens.rows[0] ? remessaDe.get(itens.rows[0].remessa_id) : undefined;
  // A peça está num envio que a sessão não leu: dizer "sem envio" seria falso.
  if (itens.rows[0] && !atual) return falha("envio atual sem leitura");

  return {
    ok: true,
    historico: {
      linha: linhaDoTempo({
        extracao: dado?.extraido_em ? { em: dado.extraido_em, por: nome(dado.extraido_por) } : null,
        fechamento: dado?.tapado_em ? { em: dado.tapado_em, por: nome(dado.tapado_por), material: dado.tapamento_material } : null,
        reaberturas: reaberturas.rows.map((r) => ({ id: r.id, em: r.reaberto_em, por: nome(r.reaberto_por), motivo: r.motivo, extraidoEm: r.extraido_em_antigo, tapadoEm: r.tapado_em_antigo })),
        envios: remessas.rows.map((r) => ({ id: r.id, codigo: r.codigo, em: r.criado_em, por: nome(r.criado_por), laboratorio: r.laboratorio?.nome ?? null, transportadoPor: r.transportado_por })),
        retiradas: retiradas.rows.map((r) => ({ id: r.id, envio: codigoDe(r.remessa_id), em: r.retirado_em, por: nome(r.retirado_por), motivo: r.motivo, porCancelamento: r.por_cancelamento })),
        recebimentos: registros.registros.map((r) => ({ id: r.id, envio: codigoDe(r.envioId), em: r.em, por: r.por, situacao: r.situacao, observacao: r.observacao, motivoCorrecao: r.motivoCorrecao, visto: r.visto })),
        eventos: comNome,
      }),
      naoEnsaiar: new Map([...marcasNaoEnsaiar(comNome)].map(([id, e]) => [id, { motivo: e.motivo ?? "", por: e.por ?? "", em: e.em }])),
      envio: atual
        ? { id: atual.id, codigo: atual.codigo, dataEnvio: atual.data_envio, transportadoPor: atual.transportado_por, laboratorio: atual.laboratorio }
        : null,
      recebimento: (atual && registros.registros.find((r) => r.envioId === atual.id)) ?? null,
      correcoes: comNome.filter((e) => e.tipo === "profundidade"),
      extracao: dado?.extraido_em ? { em: dado.extraido_em, por: nome(dado.extraido_por), fechadoEm: dado.tapado_em, material: dado.tapamento_material } : null,
    },
  };
}
