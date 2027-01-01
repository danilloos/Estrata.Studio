import { notFound } from "next/navigation";
import { podeEscrever, podeFiscalizarUsina, podeGerirNc, podeVerRelatorios, requireActiveObra } from "@/lib/auth";
import {
  getFpDoLote,
  getLoteById,
  listAplicacoesByLote,
  numeroDaNotaDaUsina,
} from "@/lib/lote/detalhe/queries";
import { massaDosLotes } from "@/lib/lote/escopo";
import { calcularMediasLote, situacaoLaboratorioLote } from "@/lib/lote/detalhe/media";
import type { MediaLoteBloco } from "./MediaLote";
import { toleranciaTeor, toleranciaTemperatura } from "@/lib/domain/usinagem/regras";
import { temperaturaAlvoDoTraco } from "@/lib/ficha/valores_projeto";
import { getLimiteEfetivo } from "@/lib/limite_aceite/queries";
import type { DecisaoRegra } from "@/lib/domain/types";
import { isEnsaioFamilia, isEnsaioEtapa } from "@/lib/ensaio/status";
import type { EnsaioFormValues } from "@/lib/ensaio/schema";
import { LoteDetalhe } from "./LoteDetalhe";

/**
 * Tela 7 — Detalhe do Lote de Usinagem (T-16 + T-16.x / T-O0).
 *
 * Server Component que busca lote + aplicações (RLS filtra por tenant+
 * obra automaticamente). Se o lote não existe ou não é acessível pelo
 * usuário, `notFound()` devolve **404 real** — espelhando T-12 (NF-e
 * Detalhe), que corrigiu o bug do placeholder devolvendo 200 para qualquer id.
 *
 * T-16.x (botões de status via motor T-14): a sugestão do motor é computada
 * aqui (server-side, função pura em TypeScript — sem IO) e passada como
 * prop `sugestaoMotor` para `LoteDetalhe`. Quando `teor_ligante_aferido`
 * é null (lote rascunho sem aferição), o motor não roda → `sugestao=null`.
 *
 * T-105: `sugestaoTemperatura` é uma SEGUNDA sugestão independente (faixa de
 * temperatura de usinagem, sem relação com o teor) — prop separada em vez de
 * um array genérico, porque só existem essas 2 regras hoje e um array
 * obrigaria reescrever ~20 call sites de teste que já passam `sugestaoMotor`
 * sozinha (YAGNI: generalizar pra N sugestões quando N=2 é conhecido).
 *
 * Visual: tela de detalhe do lote (ver `DESIGN.md`).
 *
 * Trilha de rastreabilidade:
 *   - Upstream: NF-e de origem (se `nfe_id` preenchido via FK T-13 / migration
 *     0010) → link para `/nfe/[id]`.
 *   - Downstream: aplicações CBUQ (T-18+ modelará; `listAplicacoesByLote`
 *     retorna `[]` até lá).
 */
export default async function LoteDetalhePage(
  props: {
    params: Promise<{ id: string }>;
    /**
     * T-16.y — deep-link `?action=addEnsaio&familia=X&etapa=Y&tipo=Z` emitido
     * pelas rows de amarração Lote→Ensaio em T-24.B (`lib/pendencia/queries.ts`).
     * Assíncrono (T-111, Next 15 pattern — params/searchParams como Promise).
     * `tipo` é opcional: a pendência pode não conhecer o tipo exato; o usuário
     * preenche/ajusta no form.
     */
    searchParams?: Promise<{
      action?: string;
      familia?: string;
      etapa?: string;
      tipo?: string;
    }>;
  }
) {
  const searchParams = await props.searchParams;
  const params = await props.params;
  const obraId = await requireActiveObra();
  const { id } = params;

  // Quem abre o detalhe (relatórios ou fiscal da usina) é decidido uma vez só, no layout de `/lotes`: o apontador
  // nem chega aqui. Aqui só se separa quem vê relatórios (fator e média) do fiscal (só a situação do laboratório).
  const verRelatorios = await podeVerRelatorios(obraId);
  const fiscalDaUsina = !verRelatorios && (await podeFiscalizarUsina(obraId));

  // 0180: o fator de pagamento mora em tabela própria, fechada a quem não vê relatórios; só quem vê é consultado.
  const [lote, aplicacoes, fp, massas] = await Promise.all([
    getLoteById(id, obraId),
    listAplicacoesByLote(id),
    verRelatorios ? getFpDoLote(id) : null,
    massaDosLotes(obraId, [id]),
  ]);

  // 404 real — RLS já filtrou; null significa "não existe OU não acessível".
  if (!lote) {
    notFound();
  }

  // T-16.x: sugestão do motor T-14 — só roda quando há teor aferido.
  // `teor_ligante_alvo` vem do join projeto_dosagem (sempre presente); já
  // `teor_ligante_aferido` é null em rascunho. Motor é puro TS → pode rodar
  // em Server Component sem IO.
  // Fase 4 (limites de aceite): tolerância efetiva da config tenant→obra
  // substitui a default normativa quando configurada (só aperta — validado
  // na escrita). Faixa por %RAP segue a regra R4 do ensaio de campo — o
  // limite injetado aqui é o teto aplicado ao lote.
  let sugestaoMotor: DecisaoRegra | null = null;
  if (lote.teor_ligante_aferido !== null) {
    const limiteTeor = await getLimiteEfetivo(obraId, "tolerancia_teor");
    const toleranciaEfetiva = Math.min(
      limiteTeor.pp_acima_30_rap,
      limiteTeor.pp_20_30_rap,
      limiteTeor.pp_ate_20_rap
    );
    sugestaoMotor = toleranciaTeor({
      teorProjeto: lote.teor_ligante_alvo,
      teorAferido: lote.teor_ligante_aferido,
      ...(toleranciaEfetiva < 0.3 ? { toleranciaPP: toleranciaEfetiva } : {}),
    });
  }

  // T-105: segunda sugestão do motor, independente da de teor — a faixa de
  // temperatura de usinagem não tem relação com o teor de ligante. Só roda
  // quando o lote tem temperatura aferida (rascunho sem aferição → sem
  // sugestão, mesmo padrão do teor acima).
  let sugestaoTemperatura: DecisaoRegra | null = null;
  if (lote.temperatura_mistura !== null) {
    // DECISÃO-52: alvo do traço do lote ± tol_c, e piso de compactação.
    const [limiteTemp, temperaturaProjeto] = await Promise.all([
      getLimiteEfetivo(obraId, "temperatura_mistura"),
      temperaturaAlvoDoTraco(lote.dosagem_id),
    ]);
    sugestaoTemperatura = toleranciaTemperatura({
      temperaturaMistura: lote.temperatura_mistura,
      temperaturaProjeto,
      tolC: limiteTemp.tol_c,
      compactacaoMinC: limiteTemp.compactacao_min_c,
      tetoSemAlvoC: limiteTemp.teto_sem_alvo_c,
    });
  }

  // T-227 S4 (DECISÃO-64): média do lote — desvio de cada ficha FE20 (teor) e
  // FE22 (espessura) contra a tolerância da média do limite efetivo.
  // P-04: as fichas são "Ver relatórios"; sem esse acesso (fiscal da usina) o banco não as entrega,
  // então a média nem é calculada nem mostrada (seria uma média "sem fichas" enganosa).
  const [podeAbrirNc, podeCriarFicha] = await Promise.all([
    podeGerirNc(obraId),
    podeEscrever(),
  ]);
  const { medias, leituraFalhou: mediaLeituraFalhou } = verRelatorios
    ? await calcularMediasLote(obraId, lote.id)
    : { medias: null, leituraFalhou: false };
  // Campo: o fiscal da usina não vê a média, mas vê a situação do laboratório (só a palavra). O lote já passou
  // pela RLS (`getLoteById` acima); a leitura das fichas, travada nesse lote e obra, é feita pelo servidor.
  // Só o fiscal da usina recebe a etiqueta (decisão do dono, e a matriz diz "só fiscal"); o apontador já foi
  // levado à tela inicial acima.
  const situacaoLaboratorio = fiscalDaUsina ? await situacaoLaboratorioLote(obraId, lote.id) : undefined;
  // Sem relatórios o fator de pagamento (que vem de ensaios) não é consultado nem chega ao componente.
  // 0248: quem não vê relatórios não lê a nota; o número vem da visão sem preço.
  const nfeNumero = !verRelatorios && lote.nfe_id ? await numeroDaNotaDaUsina(lote.nfe_id) : lote.nfe_numero;
  const loteParaTela = { ...lote, ...fp, nfe_numero: nfeNumero };
  const mediasLote: MediaLoteBloco[] = medias
    ? [
        { chave: "teor", titulo: "Teor de ligante (FE20)", resultado: medias.teor },
        { chave: "espessura", titulo: "Espessura (FE22)", resultado: medias.espessura },
      ]
    : [];

  // T-16.y — parse do deep-link addEnsaio. Server-side validation autoritativa
  // via isEnsaioFamilia/isEnsaioEtapa (defense in depth); a Server Action
  // `createEnsaioAction` re-roda zod. Se familia/etapa inválidas → omitimos
  // ensaioInitialValues (form não aparece; URL stale não quebra a página).
  // ref_* são travados ao lote da URL — o form inline não permite trocar.
  let ensaioInitialValues: Partial<EnsaioFormValues> | undefined;
  if (
    searchParams?.action === "addEnsaio" &&
    searchParams.familia &&
    isEnsaioFamilia(searchParams.familia) &&
    searchParams.etapa &&
    isEnsaioEtapa(searchParams.etapa)
  ) {
    ensaioInitialValues = {
      familia: searchParams.familia,
      etapa: searchParams.etapa,
      tipo: searchParams.tipo ?? "",
      ref_tipo: "lote",
      ref_id: lote.id,
      ref_label: lote.ticket,
    };
  }

  return (
    <LoteDetalhe
      lote={loteParaTela}
      ocultarFp={!verRelatorios}
      semAcessoNota={!verRelatorios}
      aplicacoes={aplicacoes}
      massa={massas?.[lote.id] ?? null}
      sugestaoMotor={sugestaoMotor}
      sugestaoTemperatura={sugestaoTemperatura}
      mediasLote={mediasLote}
      podeAbrirNc={podeAbrirNc}
      podeCriarFicha={podeCriarFicha}
      mediaLeituraFalhou={mediaLeituraFalhou}
      situacaoLaboratorio={situacaoLaboratorio}
      ensaioInitialValues={ensaioInitialValues}
    />
  );
}
