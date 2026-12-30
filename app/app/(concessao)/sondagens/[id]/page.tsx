/**
 * Tela — Detalhe do furo (SPECS §Sondagens §5 e §7, T-193): perfil individual
 * exportável, dados do boletim, equivalente tabular do perfil (DS §9.5) e anexos.
 */

import { PodeEscreverProvider, SoEscrita } from "@/lib/hooks/usePodeEscrever";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { VoltarComHistorico } from "@/components/ui/VoltarComHistorico";
import { autorizar, getActiveObraId, podeAdministrar, podeEscreverConcessao, podeReabrirTestemunho, podeVerRelatoriosConcessao } from "@/lib/auth";
import { createServerClient } from "@/lib/supabase-server";
import { getSondagem, listSondagens, listUnidades } from "@/lib/sondagem/queries";
import { assinarAnexosSondagem } from "@/lib/sondagem/anexo";
import { listEnsaiosPorCamadas } from "@/lib/sondagem/ensaios";
import {
  COORD_ORIGEM_ROTULO,
  COTA_ORIGEM_ROTULO,
  ORIGEM_DADO_ROTULO,
  CRITERIO_ROTULO,
  KM_ORIGEM_ROTULO,
  TIPO_ROTULO,
  type CriterioParalisacao,
} from "@/lib/sondagem/status";
import { formatDate, formatDecimal } from "@/lib/domain/format";
import { indiceDcp } from "@/lib/domain/sondagem/laboratorio";
import { formatKm } from "@/lib/trecho/format";
import { TRECHO_PISTA_LABEL } from "@/lib/trecho/status";
import { SEGMENTO_TIPO_PISTA_LABEL } from "@/lib/segmento/schema";
import { FAIXA_ROTULO, SENTIDO_ROTULO } from "@/lib/domain/testemunho/reserva";
import { FUNCAO_PAVIMENTO_ROTULO, nomeDoDefeito, rotuloEstados, rotuloMaterial, SEM_DEFEITO } from "@/lib/domain/sondagem/janela_pavimento";
import { motivosDeConferencia } from "@/lib/sondagem/conferencia";
import { ensaioConcluido } from "@/lib/domain/testemunho/laudo";
import { CorteJanela } from "@/components/sondagem/CorteJanela";
import { PerfilExportavel } from "./PerfilExportavel";
import { AcoesSondagem } from "./AcoesSondagem";
import { AnexosPanel } from "./AnexosPanel";
import { TestemunhoPanel } from "./TestemunhoPanel";
import { lerDadoTestemunho } from "@/lib/testemunho/dados";
import { lerHistorico } from "@/lib/testemunho/historico";
import { faltasDoTestemunho } from "@/lib/testemunho/laudo";
import { HistoricoDoTestemunho, LaudoDoTestemunho } from "./HistoricoELaudo";
import { EnsaiosPorCamada } from "./EnsaiosPorCamada";
import { SondagemFormPanel } from "@/app/(operacao)/sondagens/SondagemFormPanel";

type Linha = Record<string, unknown>;

const lista = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);
const txt = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v : v == null ? null : String(v));
const num = (v: unknown, casas = 2): string | null =>
  typeof v === "number" && Number.isFinite(v) ? (v === 0 ? "0" : formatDecimal(v, casas)) : null;

function Dado({ rotulo, valor, mono = false }: { rotulo: string; valor: ReactNode; mono?: boolean }) {
  if (valor === null || valor === undefined || valor === "") return null;
  return (
    <div className="min-w-0">
      <dt className="text-app-label text-lichen">{rotulo}</dt>
      <dd className={mono ? "font-mono tnum text-app-body text-forest-ink" : "text-app-body text-forest-ink"}>{valor}</dd>
    </div>
  );
}

function Bloco({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="font-display text-app-h2 text-forest-ink">{titulo}</h2>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2">{children}</dl>
    </section>
  );
}

function Tabela({ titulo, colunas, linhas }: { titulo: string; colunas: string[]; linhas: (ReactNode | null)[][] }) {
  if (linhas.length === 0) return null;
  return (
    <div className="space-y-1.5 min-w-0">
      <h3 className="text-app-card font-medium text-forest-ink">{titulo}</h3>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-app-body">
          <thead>
            <tr>
              {colunas.map((c) => (
                <th key={c} scope="col" className="border border-data bg-parchment px-2 py-1.5 text-left text-app-label font-medium text-lichen">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {linhas.map((l, i) => (
              <tr key={i}>
                {l.map((c, k) => (
                  <td key={k} className="border border-data px-2 py-1.5 align-top text-forest-ink">
                    {c ?? "—"}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Destino do "Voltar" sem tela anterior no app, quando não há obra da concessão: o mapa, com os furos ligados. */
const MAPA_DE_FUROS = "/obras?vista=materiais&camadas=furos";

/** Concessão da obra ativa, ou null (sem cookie, ou obra que o usuário não alcança). Nunca redireciona. */
async function concessaoDaObraAtiva(): Promise<string | null> {
  const obraId = await getActiveObraId();
  if (!obraId) return null;
  const supabase = await createServerClient();
  const { data } = await supabase.from("obra").select("projeto_id").eq("id", obraId).maybeSingle();
  return (data as { projeto_id?: string } | null)?.projeto_id ?? null;
}

const mono = (v: string | null) => (v === null ? null : <span className="font-mono tnum">{v}</span>);

export default async function SondagemDetalhePage(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const s = await getSondagem(id);
  if (!s) notFound();

  // T-281 J2 (DECISÃO-128): a página vale pela concessão do furo; a obra ativa é opcional.
  const [unidades, anexos, ctx, acervo, ensaiosCamadas, escreve, projetoAtivo, dadoTestemunho, podeReabrir, historico, verLaudo] = await Promise.all([
    listUnidades(s.projeto_id),
    assinarAnexosSondagem(s.anexos),
    autorizar(),
    listSondagens(s.projeto_id),
    listEnsaiosPorCamadas(s.camadas.map((c: Linha) => String(c.id))),
    podeEscreverConcessao(s.projeto_id),
    concessaoDaObraAtiva(),
    s.tipo === "testemunho" ? lerDadoTestemunho(s.id) : null,
    // 0232: o botão de reabrir usa a mesma função de permissão da action.
    s.tipo === "testemunho" ? podeReabrirTestemunho(s.projeto_id) : false,
    s.tipo === "testemunho" ? lerHistorico(s.id) : null,
    // 0246: a seção do laudo usa a mesma função de permissão da rota do PDF.
    s.tipo === "testemunho" ? podeVerRelatoriosConcessao(s.projeto_id) : false,
  ]);
  const faltasLaudo =
    historico?.ok && !ensaiosCamadas.falhou
      ? faltasDoTestemunho(s.camadas.map((c: Linha) => ({ id: String(c.id), sufixo: txt(c.sufixo) })), ensaiosCamadas.porCamada, historico.historico)
      : null;
  const obraDaConcessao = projetoAtivo === s.projeto_id;
  // Candidatos a furo de origem: o acervo todo da concessão, menos o próprio furo.
  // Falha na leitura do acervo: sem candidatos, com aviso visível (nunca "não há outros furos").
  const origens = (acervo.ok ? acervo.sondagens : []).filter((o) => o.id !== s.id).map((o) => ({ id: o.id, codigo: o.codigo }));
  const admin = podeAdministrar(ctx);
  const nomeUnidade = new Map(unidades.map((u) => [u.id, u.nome]));
  const d = s.dados;
  const criterio = txt(d.criterio_paralisacao);
  const ehJanela = s.tipo === "pavimento";
  const temLocal = ehJanela || s.tipo === "testemunho";
  const comPavimento = temLocal || s.tipo === "poco_inspecao";
  const rotulo = (mapa: Readonly<Record<string, string>>, v: unknown) => mapa[txt(v) ?? ""] ?? null;
  const localPavimento = [
    rotulo(TRECHO_PISTA_LABEL, d.pav_pista),
    rotulo(SEGMENTO_TIPO_PISTA_LABEL, d.pav_tipo_pista),
    rotulo(FAIXA_ROTULO, d.pav_faixa),
    rotulo(SENTIDO_ROTULO, d.pav_sentido),
  ].filter(Boolean).join(" · ");
  const [compCm, largCm] = [num(d.janela_comprimento_cm, 0), num(d.janela_largura_cm, 0)];
  const defeitos = lista(d.janela_defeitos);
  const estadosDe = (c: Linha) =>
    rotuloEstados(
      { estados: lista(c.estados_pavimento), outroTexto: txt(c.estado_outro_texto), visuais: lista(c.estados_visuais) },
      (ensaiosCamadas.porCamada.get(String(c.id)) ?? []).some(ensaioConcluido),
    );
  // Janela e testemunho: a lista do que falta aparece antes do clique. Os outros tipos seguem com a resposta do servidor.
  const faltas = temLocal
    ? motivosDeConferencia({ ...d, tipo: s.tipo, prof_final_m: s.prof_final_m, rodovia: s.rodovia, km: s.km, lado: s.lado }, s.camadas, s.anexos)
    : undefined;

  return (
    <PodeEscreverProvider podeEscrever={escreve}>
    <div className="space-y-5 p-4 lg:p-6 max-w-[1400px] mx-auto">
      <VoltarComHistorico fallbackHref={obraDaConcessao ? "/sondagens" : MAPA_DE_FUROS} />
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-app-h1 text-forest-ink">
            <span className="font-mono">{s.codigo}</span>
            <span className="font-sans font-semibold text-app-card text-lichen ml-2">{TIPO_ROTULO[s.tipo]}</span>
          </h1>
          <p className="mt-1 text-app-body text-lichen">
            {s.km !== null ? (
              <span className="font-mono tnum">
                {s.rodovia} · km {formatKm(s.km)}
                {s.lado ? ` · ${s.lado}` : ""}
              </span>
            ) : (
              "Fora da malha: não entra no perfil longitudinal"
            )}
            {s.executora ? ` — ${s.executora}` : ""}
          </p>
          {s.codigo_provisorio && s.codigo_provisorio !== s.codigo ? (
            <p className="mt-1 text-app-body text-lichen">
              Código dado em campo: <span className="font-mono">{s.codigo_provisorio}</span>
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-start justify-end gap-2">
          <SondagemFormPanel
            sondagem={s}
            unidades={unidades}
            sondagens={origens}
            ctaLabel="Editar"
            ctaVariant="outline"
            podeGerenciarUnidades={admin}
          />
          <SoEscrita>
            <AcoesSondagem id={s.id} codigo={s.codigo} status={s.status} podeExcluir={admin} faltas={faltas} />
          </SoEscrita>
        </div>
      </header>

      {!acervo.ok && (
        <p role="alert" className="rounded-input bg-status-warn-bg px-3 py-2 text-app-label text-status-warn-text">
          Não foi possível carregar o acervo da concessão: a lista de furo de origem da edição está vazia. Atualize a página.
        </p>
      )}

      <div className="grid grid-cols-1 gap-6 2xl:grid-cols-[minmax(0,760px)_minmax(0,1fr)] items-start">
        <PerfilExportavel sondagem={s} unidades={unidades} />

        <div className="space-y-6 min-w-0">
          {temLocal && (ehJanela || s.camadas.length > 0) && (
            <section aria-labelledby="corte-titulo" className="space-y-3">
              <h2 id="corte-titulo" className="font-display text-app-h2 text-forest-ink">
                {ehJanela ? "Janela de pavimento" : "Corte do pavimento"}
              </h2>
              {ehJanela && (
                <dl className="space-y-2">
                  <Dado rotulo="Comprimento × largura" valor={compCm && largCm ? `${compCm} × ${largCm} cm` : "Não informado"} mono />
                  <Dado
                    rotulo="Defeitos da superfície"
                    valor={
                      defeitos.length === 0 ? (
                        "Não informado"
                      ) : (
                        <ul>
                          {defeitos.map((c) => (
                            <li key={c}>{c === SEM_DEFEITO ? nomeDoDefeito(c) : `${c}: ${nomeDoDefeito(c) ?? "fora da lista"}`}</li>
                          ))}
                        </ul>
                      )
                    }
                  />
                </dl>
              )}
              <CorteJanela
                codigo={s.codigo}
                rascunho={s.status === "rascunho"}
                camadas={s.camadas.map((c: Linha) => ({
                  funcao: txt(c.funcao_pavimento),
                  materialCod: txt(c.material_pavimento_cod),
                  materialTexto: txt(c.material_pavimento),
                  de: Number(c.prof_de_m),
                  ate: Number(c.prof_ate_m),
                  estados: estadosDe(c),
                }))}
              />
            </section>
          )}

          <Bloco titulo="Localização">
            <Dado rotulo="Rodovia · km" valor={s.km !== null ? `${s.rodovia ?? ""} ${formatKm(s.km)}` : "Fora da malha"} mono />
            <Dado rotulo="Origem do km" valor={KM_ORIGEM_ROTULO[txt(d.km_origem) as keyof typeof KM_ORIGEM_ROTULO]} />
            <Dado rotulo="Lado · afastamento" valor={[s.lado, num(d.afastamento_m) && `${num(d.afastamento_m)} m`].filter(Boolean).join(" · ")} mono />
            {temLocal && <Dado rotulo="Local no pavimento" valor={localPavimento} />}
            <Dado rotulo="Distância ao eixo" valor={num(d.distancia_eixo_m, 1) && `${num(d.distancia_eixo_m, 1)} m`} mono />
            <Dado
              rotulo="Coordenada"
              valor={s.latitude !== null && s.longitude !== null ? `${formatDecimal(s.latitude, 6)}, ${formatDecimal(s.longitude, 6)}` : null}
              mono
            />
            <Dado rotulo="Entrada da posição" valor={COORD_ORIGEM_ROTULO[txt(d.coord_origem) as keyof typeof COORD_ORIGEM_ROTULO]} />
            {txt(d.utm_e) && (
              <Dado rotulo="UTM (E · N · fuso)" valor={`${num(d.utm_e, 3)} · ${num(d.utm_n, 3)} · ${txt(d.utm_fuso)} ${txt(d.datum) ?? ""}${d.datum_inferido === true ? " (suposto)" : ""}`} mono />
            )}
            <Dado rotulo="Estaca de projeto" valor={txt(d.estaca)} mono />
            <Dado rotulo="Estaqueamento" valor={txt(d.estaqueamento)} />
            <Dado rotulo="Km SNV" valor={typeof d.km_snv === "number" ? formatDecimal(d.km_snv, 3) : null} mono />
            <Dado rotulo="Cota da boca" valor={s.cota_boca_m !== null ? `${num(s.cota_boca_m, 3)} m` : "Sem cota"} mono />
            <Dado rotulo="Origem da cota" valor={COTA_ORIGEM_ROTULO[s.cota_origem as keyof typeof COTA_ORIGEM_ROTULO]} />
          </Bloco>

          <Bloco titulo="Execução">
            <Dado rotulo="Executora" valor={s.executora} />
            <Dado rotulo="Laboratório" valor={txt(d.laboratorio)} />
            <Dado rotulo="Responsável técnico" valor={[txt(d.responsavel_tecnico), txt(d.crea) && `CREA ${txt(d.crea)}`].filter(Boolean).join(" · ")} />
            <Dado rotulo="ART" valor={txt(d.art)} mono />
            <Dado rotulo="Sondador" valor={txt(d.sondador)} />
            <Dado rotulo="Documento" valor={[txt(d.documento_numero), txt(d.documento_revisao) && `rev. ${txt(d.documento_revisao)}`].filter(Boolean).join(" ")} mono />
            <Dado rotulo="OS / contrato" valor={txt(d.os_contrato)} mono />
            <Dado rotulo="Período" valor={[formatDate(txt(d.data_inicio)), formatDate(s.data_fim)].filter(Boolean).join(" a ")} mono />
            <Dado rotulo="Origem do dado" valor={[ORIGEM_DADO_ROTULO[s.origem_dado], txt(d.origem_ref)].filter(Boolean).join(" · ")} />
            <Dado rotulo="Data do documento (referência)" valor={formatDate(txt(d.data_documento))} mono />
            <Dado rotulo="Prof. programada" valor={num(d.prof_programada_m) && `${num(d.prof_programada_m)} m`} mono />
            <Dado rotulo="Prof. final" valor={`${num(s.prof_final_m)} m`} mono />
            <Dado rotulo="Paralisação" valor={criterio ? (CRITERIO_ROTULO[criterio as CriterioParalisacao] ?? criterio) : null} />
            <Dado rotulo="Obs. da paralisação" valor={txt(d.paralisacao_obs)} />
            <Dado rotulo="Finalidade" valor={txt(d.finalidade)} />
            <Dado rotulo="Observação" valor={txt(d.observacao)} />
          </Bloco>

          {dadoTestemunho && (
            <TestemunhoPanel
              sondagemId={s.id}
              dado={dadoTestemunho.ok ? dadoTestemunho.dado : null}
              anexos={anexos}
              erroLeitura={dadoTestemunho.ok ? undefined : dadoTestemunho.error}
              podeReabrir={podeReabrir}
            />
          )}
          {historico && <HistoricoDoTestemunho leitura={historico.ok ? { ok: true, linha: historico.historico.linha } : historico} />}

          <AnexosPanel sondagemId={s.id} anexos={anexos} podeExcluir={admin} />
        </div>
      </div>

      {verLaudo && <LaudoDoTestemunho sondagemId={s.id} faltas={faltasLaudo} />}

      <EnsaiosPorCamada
        codigo={s.codigo}
        camadas={s.camadas.map((c: Linha) => ({
          id: String(c.id),
          prof_de_m: Number(c.prof_de_m),
          prof_ate_m: Number(c.prof_ate_m),
          descricao: txt(c.descricao),
          letra: s.tipo === "testemunho" ? txt(c.sufixo) : null,
          estado: { estados: lista(c.estados_pavimento), outroTexto: txt(c.estado_outro_texto), visuais: lista(c.estados_visuais) },
        }))}
        ensaios={Object.fromEntries(ensaiosCamadas.porCamada)}
        falhou={ensaiosCamadas.falhou}
        semObra={!obraDaConcessao}
        podeEscrever={escreve}
        testemunho={historico?.ok ? { sondagemId: s.id, marcas: Object.fromEntries(historico.historico.naoEnsaiar) } : undefined}
      />

      <section aria-labelledby="registros-titulo" className="space-y-4">
        <h2 id="registros-titulo" className="font-display text-app-h2 text-forest-ink">
          Registros do boletim
        </h2>
        {s.camadas.length + s.spt.length + s.na.length + s.manobras.length + s.dcp.length === 0 && (
          <p className="text-app-body text-lichen">Nenhuma camada, cravação, leitura de NA ou DCP, nem manobra lançada.</p>
        )}
        <div className={`grid gap-6 ${comPavimento ? "" : "xl:grid-cols-2"}`}>
          <Tabela
            titulo="Camadas"
            colunas={["De (m)", "Até (m)", ...(comPavimento ? ["Função", "Material", "Estado"] : []), "Unidade", "Descrição", "Origem"]}
            linhas={s.camadas.map((c: Linha) => [
              mono(num(c.prof_de_m)),
              mono(num(c.prof_ate_m)),
              ...(comPavimento
                ? [rotulo(FUNCAO_PAVIMENTO_ROTULO, c.funcao_pavimento), rotuloMaterial(txt(c.material_pavimento_cod), txt(c.material_pavimento)), estadosDe(c).join("; ") || null]
                : []),
              nomeUnidade.get(txt(c.unidade_id) ?? "") ?? "Não classificada",
              `${txt(c.descricao) ?? ""}${c.lente === true ? " (lente)" : ""}`,
              txt(c.origem)?.replace("_", " ") ?? null,
            ])}
          />
          <Tabela
            titulo="SPT"
            colunas={["Prof. (m)", "Golpes / penetração (cm)", "N-SPT"]}
            linhas={s.spt.map((r: Linha) => [
              mono(num(r.prof_m)),
              mono([1, 2, 3].map((i) => `${txt(r[`golpes_${i}`]) ?? "—"}/${txt(r[`pen_${i}_cm`]) ?? "—"}`).join(" · ")),
              mono(typeof r.nspt === "number" ? String(r.nspt) : "impenetrável"),
            ])}
          />
          <Tabela
            titulo="Nível d'água"
            colunas={["Leitura", "Data", "NA (m)", "Furo (m)"]}
            linhas={s.na.map((r: Linha) => [
              txt(r.tipo) === "24h" ? "24 h" : txt(r.tipo),
              mono([formatDate(txt(r.data)), txt(r.hora)].filter(Boolean).join(" ") || null),
              r.nao_encontrado === true ? "Não encontrado" : mono(num(r.prof_na_m)),
              mono(num(r.prof_furo_m)),
            ])}
          />
          <Tabela
            titulo="Manobras"
            colunas={["De (m)", "Até (m)", "Diâm.", "Recup. (%)", "RQD (%)", "Alter. · Frat."]}
            linhas={s.manobras.map((m: Linha) => [
              mono(num(m.prof_de_m)),
              mono(num(m.prof_ate_m)),
              txt(m.diametro),
              mono(num(m.recuperacao_pct, 1)),
              mono(num(m.rqd_pct, 1)),
              [txt(m.grau_alteracao), txt(m.grau_fraturamento)].filter(Boolean).join(" · ") || null,
            ])}
          />
          <Tabela
            titulo="DCP"
            colunas={["De (mm)", "Até (mm)", "Golpes", "DN (mm/golpe)"]}
            linhas={indiceDcp(s.dcp.map((r: Linha) => ({ prof_mm: Number(r.prof_mm), golpes: Number(r.golpes) }))).map((i) => [
              mono(formatDecimal(i.de_mm, 1)),
              mono(formatDecimal(i.ate_mm, 1)),
              mono(String(i.golpes)),
              mono(formatDecimal(i.dn_mm_golpe, 2)),
            ])}
          />
        </div>
      </section>
    </div>
    </PodeEscreverProvider>
  );
}
