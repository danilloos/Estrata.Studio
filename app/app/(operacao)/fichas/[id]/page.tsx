import { EXPORTERS } from "@/lib/export/excel";
import { notFound } from "next/navigation";
import {
  ehSoLaboratorio,
  exigirVerRelatorios,
  exportacoesDaFicha,
  podeDescartarFicha,
  podeEscrever,
  podeLigarEquipamentoLote,
  podePreencherFicha,
  podeTransitarFicha,
  podeVerFichas,
  requireObraDaFicha,
  requireUser,
  resolveUserContext,
} from "@/lib/auth";
import {
  listEquipamentosDaFichaLaboratorio,
  listEquipamentosLaboratorio,
  listLotesLaboratorio,
} from "@/lib/ficha/laboratorio";
import { AmostraDaFicha } from "./AmostraDaFicha";
import { AssinaturaDoLaudo } from "./AssinaturaDoLaudo";
import { EquipamentosLaboratorio } from "./EquipamentosLaboratorio";
import { createServerClient } from "@/lib/supabase-server";
import {
  getFichaById,
  listVersoesByFichaId,
  listEquipamentosDaFicha,
  listDecisoesByFichaId,
  listEmissoesByFichaId,
  getRepeticaoDaFicha,
} from "@/lib/ficha/queries";
import { pdfLiberado } from "@/lib/ficha/assinatura";
import { listAssinaturasByFichaId, situacaoDaAssinatura } from "@/lib/ficha/assinatura_leitura";
import { listarGmmValidadas } from "@/lib/ficha/gmm_leitura";
import { CAMPO_GMM } from "@/lib/ficha/gmm_ref";
import { listTracosParaFicha } from "@/lib/ficha/traco";
import { ehValidadorFicha, feLigaLote, feLigaTraco, FICHA_TRANSICOES, type FichaStatus } from "@/lib/ficha/status";
import { escopoLotesDaObraNoPedido, listLotesParaFicha } from "@/lib/lote/detalhe/queries";
import { brutoDeProjeto, valoresDeProjeto, listarFe02Validadas, resolverFe02Ref } from "@/lib/ficha/valores_projeto";
import { getSpec } from "@/lib/domain/ficha_catalogo/_helpers";
import { getLimitesFichaFlatValues } from "@/lib/limite_aceite/ficha_gates";
import { FichaDetalhe } from "./FichaDetalhe";
import { GradeFichaPanel } from "./grade/GradeFichaPanel";
import { HistoricoDecisoes } from "./HistoricoDecisoes";
import { RepeticaoDaFicha } from "./RepeticaoDaFicha";
import { RecebidoDepoisDaParada } from "@/components/obras/RecebidoDepoisDaParada";
import { lancamentoAtrasado } from "@/lib/obra/atraso_queries";
import { CilindrosLigados } from "@/components/concreto/CilindrosLigados";
import { amostraDaFicha, amostrasParaFicha } from "@/lib/amostra_campo/queries";
import { materialDaFicha } from "@/lib/domain/amostra/amostra";
import { cilindrosDaFicha, divergenciasDaFicha } from "@/lib/concreto/queries";
import { FE_CODES_CONCRETO } from "@/lib/domain/concreto/moldagem";

/**
 * O que a grade lê do banco além da ficha, tudo de uma vez (as leituras não dependem umas das outras).
 */
async function lerDadosDaGrade(ficha: NonNullable<Awaited<ReturnType<typeof getFichaById>>>, obraId: string, soLaboratorio: boolean) {
  const [limitesConfig, valoresProjeto, brutoProjeto, fe02Opcoes, fe02RefInvalida, lotesOpcoes, gmmOpcoes, tracosOpcoes] = await Promise.all([
    // T-91/T-182: gates de aprovação configuráveis por obra (FE20, FE19…) —
    // resolvido aqui (server) pro recalc live client-side; a action de
    // save resolve o MESMO valor de forma independente (defense in depth).
    getLimitesFichaFlatValues(ficha.fe_code, obraId, ficha.variante),
    // S3a.4: valor de projeto do traço ligado à ficha (trava o campo na grade).
    // Só o traço entra aqui: a trava dos valores da FE02 de referência sai da FE02
    // escolhida na grade (DECISÃO-58), senão "Digitar manualmente" nunca destravaria.
    valoresDeProjeto(ficha.fe_code, ficha.projeto_dosagem_id),
    // T-245: curva de projeto do traço (FE20) trava a tabela de resultado bruto.
    brutoDeProjeto(ficha.fe_code, ficha.projeto_dosagem_id),
    // S3b.3: FE04 escolhe a FE02 validada da obra como referência.
    ficha.fe_code === "FE04" ? listarFe02Validadas(obraId) : undefined,
    resolverFe02Ref(ficha.fe_code, ficha.atributos?.fe02_ref_id, obraId).then((r) => r.invalida),
    // T-227 S4.8: lotes da obra para o seletor "Lote" (só FE20/FE22).
    feLigaLote(ficha.fe_code)
      ? soLaboratorio
        ? listLotesLaboratorio(obraId, ficha.lote_usinagem_id)
        : listLotesParaFicha(obraId, ficha.lote_usinagem_id)
      : undefined,
    // DECISÃO-474: ensaios de densidade máxima validados da obra e misturas da concessão.
    CAMPO_GMM[ficha.fe_code] ? listarGmmValidadas(obraId) : undefined,
    feLigaTraco(ficha.fe_code) ? listTracosParaFicha(obraId, ficha.projeto_dosagem_id) : undefined,
  ]);
  return { limitesConfig, valoresProjeto, brutoProjeto, fe02Opcoes, fe02RefInvalida, lotesOpcoes, gmmOpcoes, tracosOpcoes };
}

/**
 * Tela — Detalhe da Ficha de Ensaio (T-40.0 + T-40.B Phase 2c migração).
 *
 * **Migração T-40.B Phase 2c (2026-08-05):** `/fichas/[id]` é a rota canônica.
 * Wave 1 FEs (FE02/FE17/FE19/FE20/FE22/FE33/FE34 — `getSpec()` responde)
 * renderizam `<GradeFichaPanel>` (Excel-like editor do spec §6.5). Demais FEs
 * (Wave 2+) fazem fallback para `<FichaDetalhe>` server-only legacy até serem
 * catalogadas.
 *
 * Antes: `/fichas/[id]` sempre renderizava FichaDetalhe (read-only); grade
 * ficava em `/fichas/[id]/grade` rota paralela. Agora: uma URL só, melhor UX.
 * `/fichas/[id]/grade` agora faz redirect 308 → `/fichas/[id]` (mantida para
 * links existentes e testes Playwright).
 *
 * Server Component — busca ficha + versões + userCtx em paralelo (Promise.all).
 * RLS filtra por tenant+obra automaticamente. `notFound()` se null.
 *
 * Trilha de rastreabilidade:
 *   - Upstream: ensaio_id (FK lógica para `ensaio`), projeto_dosagem_id,
 *     lote_usinagem_id.
 *   - Downstream: versões históricas (timeline auditoria jsonb).
 */
export default async function FichaDetalhePage(
  props: {
    params: Promise<{ id: string }>;
  }
) {
  const params = await props.params;
  const { id } = params;
  // 0227: o laboratório não tem obra ativa; a obra vem da própria ficha (a RLS só mostra as da concessão dele).
  const soLaboratorio = await ehSoLaboratorio();
  // P-04: ficha é "Ver relatórios" — fiscal da usina e apontador voltam para /home.
  const obraId = soLaboratorio ? await requireObraDaFicha(id) : await exigirVerRelatorios();
  const user = await requireUser();
  const supabase = await createServerClient();

  // Cada ida ao banco custa uma espera (servidor e banco longe um do outro): o que não depende da ficha sai junto
  // com a leitura dela, e as respostas de permissão ficam guardadas no pedido (`cache()` em `lib/auth.ts`) para as
  // perguntas de baixo não irem de novo. Nada é montado para a tela antes de a permissão e a ficha serem conferidas
  // logo abaixo (laboratório sem `podeVerFichas` ou ficha nula: `notFound()`).
  const fichaP = getFichaById(id, obraId);
  // O seletor de lote (FE20/FE22) começa pelos vínculos de usina da obra; a página ainda não sabe o tipo da ficha, então
  // só essa leitura pequena (não a lista de lotes) sai já, junto com a ficha, e `listLotesParaFicha` a acha pronta.
  // O laboratório lê os lotes por outra visão.
  if (!soLaboratorio) escopoLotesDaObraNoPedido(obraId).catch(() => {});
  // `podeVerFichas` e `podePreencherFicha` entram em `exportacoesDaFicha`; `podeEscrever`, nas funções do laboratório.
  const permissoesP = Promise.all([podeVerFichas(obraId), podePreencherFicha(obraId), soLaboratorio ? podeEscrever(obraId) : true]);
  // As listas laterais (versões, decisões, emissões, equipamentos) levam mais de uma ida: seguem em paralelo com a 2ª
  // onda e só são esperadas no fim, para não atrasá-la.
  const lateraisP = Promise.all([
    listVersoesByFichaId(id),
    soLaboratorio ? Promise.resolve([]) : listEquipamentosDaFicha(id),
    listDecisoesByFichaId(id),
    listEmissoesByFichaId(id),
    // Role gate server-side (botão Validar da grade e ações de status do detalhe — T-272 F11).
    // Em erro de RPC, resolveUserContext retorna false (deny by default).
    soLaboratorio ? null : resolveUserContext(supabase, user.id, obraId),
    soLaboratorio ? Promise.all([listEquipamentosDaFichaLaboratorio(id), listEquipamentosLaboratorio()]) : null,
    getRepeticaoDaFicha(id),
    situacaoDaAssinatura(id),
    listAssinaturasByFichaId(id),
    // O laboratório não recebe a marca: ela fala da obra, não do ensaio.
    soLaboratorio ? null : lancamentoAtrasado("ficha_en_saio", id),
  ]);
  lateraisP.catch(() => {}); // a página pode sair por `notFound()` antes de esperá-las: sem rejeição solta
  const [ficha, permissoes] = await Promise.all([fichaP, permissoesP]);
  if (soLaboratorio && !permissoes[0]) notFound();

  // 404 real — RLS já filtrou; null significa "não existe OU não acessível".
  if (!ficha) {
    notFound();
  }

  const spec = getSpec(ficha.fe_code, ficha.variante ?? undefined);
  const fichaParaPermissao = { status: ficha.status, criado_por: ficha.criado_por };
  // 0254: só o ensaio feito com amostra colhida mostra a seção; a lista de escolha só vem com a ficha aberta.
  const materialAmostra = materialDaFicha(ficha.fe_code);
  const amostraAberta = permissoes[1] && ["rascunho", "em_coleta", "em_ensaio"].includes(ficha.status);
  // 2ª onda: tudo que depende da ficha. As funções de permissão já têm resposta guardada da 1ª onda.
  const [[versoes, equipamentos, historico, emissoes, contextoValidador, equipamentosLab, repeticao, assinatura, assinaturas, atraso], [exp, podeDescartar, podeLigar, destinosDoLaboratorio, grade, amostra, amostrasOpcoes]] = await Promise.all([lateraisP, Promise.all([
    // 0228: o que esta pessoa baixa desta ficha (a mesma função da rota): PDF (com marca antes de validar) e planilha (só validada).
    exportacoesDaFicha(obraId, ficha.status),
    // Laboratório nunca valida nem devolve (DECISÃO-371); só descarta o próprio rascunho e liga equipamento.
    soLaboratorio ? podeDescartarFicha(obraId, fichaParaPermissao, user.id) : true,
    // Laboratório: só vê o botão do que a action aceita (mesmas funções de `lib/auth.ts`). DECISÃO-373: equipamento e lote
    // só na ficha que ele abriu.
    soLaboratorio ? podeLigarEquipamentoLote(obraId, { criado_por: ficha.criado_por }, user.id) : true,
    soLaboratorio
      ? Promise.all(
          FICHA_TRANSICOES[ficha.status].map(async (d) =>
            (await podeTransitarFicha(obraId, fichaParaPermissao, d, user.id)) ? d : null
          )
        ).then((ds) => ds.filter((d): d is FichaStatus => d !== null))
      : undefined,
    spec ? lerDadosDaGrade(ficha, obraId, soLaboratorio) : null,
    materialAmostra ? amostraDaFicha(id) : null,
    materialAmostra && amostraAberta ? amostrasParaFicha(obraId, materialAmostra) : [],
  ])]);
  const secaoDecisoes = <HistoricoDecisoes decisoes={historico.decisoes} desde={historico.desde} emissoes={emissoes} assinaturas={assinaturas} />;
  const avisoAtraso = atraso && (
    <div className="mx-auto max-w-[1400px] px-6 pt-6">
      <RecebidoDepoisDaParada atraso={atraso} />
    </div>
  );
  const podeValidar = contextoValidador ? ehValidadorFicha(contextoValidador) : false;
  // 0259: em ensaio, só se valida ou reprova depois da assinatura; sem ela os dois botões não aparecem.
  const destinosPermitidos =
    destinosDoLaboratorio ??
    (ficha.status === "em_ensaio" && !assinatura?.assinatura
      ? FICHA_TRANSICOES[ficha.status].filter((d) => d !== "validado" && d !== "reprovado")
      : undefined);
  // Laboratório, administrador e gestor ligam à obra; o responsável, só o administrador marca (DECISÃO-520).
  const podeResolverAssinatura = Boolean(
    contextoValidador && (assinatura?.falta === "sem_laboratorio" ? ehValidadorFicha(contextoValidador) : contextoValidador.is_tenant_admin)
  );
  let secaoEquipamentosLab: React.ReactNode = null;
  if (equipamentosLab) {
    const [ligados, todos] = equipamentosLab;
    secaoEquipamentosLab = (
      <EquipamentosLaboratorio
        fichaId={id}
        ligados={ligados}
        disponiveis={todos.filter((e) => e.ativo)}
        editavel={podeLigar && ["rascunho", "em_coleta", "em_ensaio"].includes(ficha.status)}
      />
    );
  }

  const secaoAmostra = !materialAmostra ? null : amostra ? (
    <AmostraDaFicha key={amostra.amostra?.id ?? "sem-amostra"} fichaId={id} dados={amostra} opcoes={amostrasOpcoes} editavel={podeLigar && amostraAberta} />
  ) : (
    <p role="alert" className="px-6 max-w-[1400px] mx-auto text-app-body text-status-block-text">
      Não foi possível carregar a amostra desta ficha. Atualize a página.
    </p>
  );

  // Só as fichas de rompimento de concreto podem ter cilindros moldados ligados.
  const secaoCilindros = (FE_CODES_CONCRETO as readonly string[]).includes(ficha.fe_code) ? (
    <CilindrosLigados cilindros={await cilindrosDaFicha(id)} divergencias={await divergenciasDaFicha(id)} />
  ) : null;

  // Wave 1 — GradeFichaPanel (Excel-like editor).
  if (grade) {
    const { limitesConfig, valoresProjeto, brutoProjeto, fe02Opcoes, fe02RefInvalida, lotesOpcoes, gmmOpcoes, tracosOpcoes } = grade;

    return (
      <>
      {avisoAtraso}
      <RepeticaoDaFicha {...repeticao} />
      <GradeFichaPanel
        // Traço novo recalcula a ficha no servidor: a grade nasce de novo com os valores gravados.
        key={ficha.projeto_dosagem_id ?? "sem-traco"}
        gmmOpcoes={gmmOpcoes}
        tracosOpcoes={tracosOpcoes}
        lotesOpcoes={lotesOpcoes}
        ficha={ficha}
        versoes={versoes}
        podeValidar={podeValidar}
        excelDisponivel={exp.xlsx && ficha.fe_code in EXPORTERS}
        equipamentos={equipamentos}
        limitesConfig={limitesConfig}
        valoresProjeto={valoresProjeto}
        brutoProjeto={brutoProjeto}
        fe02Opcoes={fe02Opcoes}
        fe02RefInvalida={fe02RefInvalida}
        podeDescartar={podeDescartar}
        destinosPermitidos={destinosPermitidos}
        loteEditavel={podeLigar}
        exportDisponivel={exp.pdf && pdfLiberado(ficha.status, assinatura)}
        soLaboratorio={soLaboratorio}
        assinatura={{ situacao: assinatura, podeResolver: podeResolverAssinatura }}
      />
      {secaoAmostra}
      {secaoCilindros}
      {secaoEquipamentosLab}
      {secaoDecisoes}
      </>
    );
  }

  // Wave 2+ fallback — FichaDetalhe server-only (read-only legado).
  return (
    <>
      {avisoAtraso}
      <RepeticaoDaFicha {...repeticao} />
      <FichaDetalhe ficha={ficha} versoes={versoes} equipamentos={equipamentos} podeValidar={podeValidar} podeDescartar={podeDescartar} destinosPermitidos={destinosPermitidos} soLaboratorio={soLaboratorio} />
      <div className="px-6 max-w-[1400px] mx-auto">
        <AssinaturaDoLaudo fichaId={id} status={ficha.status} versao={ficha.versao} situacao={assinatura} podeResolver={podeResolverAssinatura} />
      </div>
      {secaoAmostra}
      {secaoCilindros}
      {secaoEquipamentosLab}
      {secaoDecisoes}
    </>
  );
}
