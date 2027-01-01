import { ehSoLaboratorio, listAccessibleObras, podeEscrever, SO_CONSULTA } from "@/lib/auth";
import { cadastrosPendentes } from "@/lib/cadastro/pendentes";
import { listEquipamentosLaboratorio, listObrasLaboratorio } from "@/lib/ficha/laboratorio";
import { listTracosParaFicha, type TracoOpcao } from "@/lib/ficha/traco";
import { NovaFichaLaboratorio } from "./NovaFichaLaboratorio";
import { createServerClient } from "@/lib/supabase-server";
import { logger } from "@/lib/logger";
import { isTrechoSentido, rotuloFaixa, rotuloPista, TRECHO_SENTIDO_LABEL } from "@/lib/trecho/status";
import { listFeCodes, FICHA_CATALOG } from "@/lib/domain/ficha_catalogo";
import { listFeCodesHabilitadas, listFeCodesHabilitadasPorObra } from "@/lib/fe_habilitada/queries";
import { getEquipamentoById, getEquipamentoByIdentifier } from "@/lib/equipamento/queries";
import {
  NovaFichaWizard,
  type EtapaOption,
  type ObraOption,
  type TrechoOption,
  type FeOption,
} from "./NovaFichaWizard";
import type { EquipamentoResumo } from "./actions";

/**
 * Tela — Nova ficha por QR de equipamento (2026-08-24).
 *
 * Mobile-first (molde /campo): o técnico lê o QR colado no equipamento (ou
 * digita o código EQ), escolhe obra → trecho → tipo de ensaio e o sistema
 * abre a ficha RASCUNHO com o equipamento já vinculado (ficha_equipamento,
 * mig 0045). O form completo (campos da FE) segue em /fichas/[id].
 *
 * Deep-links: ?equipamento={uuid} (vindo do dispatcher do /campo) ou
 * ?codigo=EQ-000042 (digitação) pulam o passo 1; ?obra= pré-seleciona a
 * obra e traz seus trechos (server re-render, sem fetch client).
 */
export default async function NovaFichaPage(
  props: {
    searchParams?: Promise<Record<string, string | string[] | undefined>>;
  }
) {
  const searchParams = await props.searchParams;
  const primeiro = (v: string | string[] | undefined): string | undefined =>
    Array.isArray(v) ? v[0] : v;

  const equipamentoParam = primeiro(searchParams?.equipamento);
  const codigoParam = primeiro(searchParams?.codigo);
  const obraParam = primeiro(searchParams?.obra);

  // 0227: o laboratório abre a ficha escolhendo a obra pelo nome (sem trecho, etapa nem QR).
  if (await ehSoLaboratorio()) {
    const [obras, equipamentos] = await Promise.all([listObrasLaboratorio(), listEquipamentosLaboratorio()]);
    // DECISÃO-374: só os ensaios habilitados para a obra escolhida (mesma regra que a ação aplica ao criar).
    const [feHabilitadasPorObra, tracos] = await Promise.all([
      listFeCodesHabilitadasPorObra(obras.map((o) => o.id)),
      Promise.all(obras.map(async (o) => [o.id, await listTracosParaFicha(o.id)] as const)),
    ]);
    return (
      <div className="max-w-[560px] mx-auto px-4 py-5 lg:py-6 space-y-4">
        <header>
          <h1 className="font-display text-app-h1 text-forest-ink">Nova ficha de ensaio</h1>
          <p className="text-app-body text-lichen mt-0.5">
            Escolha a obra e o ensaio. A ficha abre em rascunho; o resto se preenche na própria ficha.
          </p>
        </header>
        <NovaFichaLaboratorio
          obras={obras}
          feCodes={listFeCodes().map((code) => ({ code, label: FICHA_CATALOG[code]?.titulo ?? code }))}
          equipamentos={equipamentos.filter((e) => e.ativo)}
          feHabilitadasPorObra={feHabilitadasPorObra}
          tracosPorObra={Object.fromEntries(tracos)}
        />
      </div>
    );
  }

  // T-275 M9: o leitor não vê o botão na lista, mas chegava aqui pelo endereço.
  // Mesmo gate das telas irmãs (usina-ensaios, campo/aplicar); a RLS já barrava a gravação.
  if (!(await podeEscrever(obraParam))) {
    return (
      <div className="max-w-[560px] mx-auto px-4 py-5 lg:py-6">
        <p className="rounded-lg border border-subtle bg-paper p-4 text-app-body text-lichen" data-testid="so-consulta">
          {SO_CONSULTA}
        </p>
      </div>
    );
  }

  // Equipamento inicial (deep-link do QR) — null deixa o passo 1 ativo.
  let equipamentoInicial: EquipamentoResumo | null = null;
  if (equipamentoParam || codigoParam) {
    const eq = equipamentoParam
      ? await getEquipamentoById(equipamentoParam)
      : await getEquipamentoByIdentifier(codigoParam as string);
    if (eq) {
      equipamentoInicial = {
        id: eq.id,
        codigo: eq.codigo,
        descricao: eq.descricao,
        marca: eq.marca ?? null,
        data_calibracao: eq.data_calibracao ?? null,
        data_validade: eq.data_validade ?? null,
        ativo: eq.ativo,
        tipos_ensaio: eq.tipos_ensaio,
      };
    }
  }

  const obras = ((await listAccessibleObras()) ?? []).map<ObraOption>((o) => ({
    id: o.id,
    nome: o.nome,
    projeto_nome: o.projeto_nome,
  }));

  // Trechos e etapas da obra selecionada (funil Control S2 — cadastro 0046).
  let trechos: TrechoOption[] = [];
  let etapas: EtapaOption[] = [];
  let tracos: TracoOpcao[] = [];
  if (obraParam) {
    const supabase = await createServerClient();
    const [{ data: trechoData, error: trechoErr }, { data: etapaData, error: etapaErr }, tracosDaObra] =
      await Promise.all([
        supabase
          .from("trecho")
          .select("id, tipo, rodovia, km_inicial, km_final, sentido, pista, faixa")
          .eq("obra_id", obraParam)
          .is("excluido_em", null)
          .order("km_inicial", { ascending: true }),
        supabase
          .from("etapa_obra")
          .select("id, nome")
          .eq("obra_id", obraParam)
          .eq("ativo", true)
          .order("ordem", { ascending: true }),
        listTracosParaFicha(obraParam),
      ]);
    tracos = tracosDaObra;

    if (trechoErr) {
      logger.warn({ err: trechoErr }, "[ficha-nova.page.trechos]");
    } else {
      trechos = ((trechoData ?? []) as unknown as Array<{
        id: string;
        tipo: string;
        rodovia: string | null;
        km_inicial: number | null;
        km_final: number | null;
        sentido: string | null;
        pista: string | null;
        faixa: string | null;
      }>).map((t) => ({
        id: t.id,
        label:
          t.tipo === "pontual"
            ? [t.rodovia, `km ${t.km_inicial} (pontual)`].filter(Boolean).join(" · ")
            : [
                t.rodovia,
                t.km_inicial != null && t.km_final != null
                  ? `km ${t.km_inicial}–${t.km_final}`
                  : null,
                t.sentido && isTrechoSentido(t.sentido) ? TRECHO_SENTIDO_LABEL[t.sentido] : t.sentido,
                t.pista && rotuloPista(t.pista),
                t.faixa && rotuloFaixa(t.faixa),
              ]
                .filter(Boolean)
                .join(" · "),
      }));
    }

    if (etapaErr) {
      logger.warn({ err: etapaErr }, "[ficha-nova.page.etapas]");
    } else {
      etapas = ((etapaData ?? []) as unknown as Array<{ id: string; nome: string }>).map((e) => ({
        id: e.id,
        nome: e.nome,
      }));
    }
  }

  // P3: sem obra escolhida ainda (step 1/2 do wizard), mostra o catálogo
  // cheio — o filtro real só importa a partir do step 4 (escolha de FE),
  // que já roda depois do usuário ter escolhido obra e re-renderizado
  // esta página via router.push(?obra=...) (mesmo mecanismo de trechos/etapas).
  const feCodesHabilitados = obraParam
    ? await listFeCodesHabilitadas(obraParam)
    : null;
  const feCodes = listFeCodes()
    .filter((code) => feCodesHabilitados === null || feCodesHabilitados.includes(code))
    .map<FeOption>((code) => ({
      code,
      label: FICHA_CATALOG[code]?.titulo ?? code,
      familia: FICHA_CATALOG[code]?.familia ?? "",
    }));

  // Obra sem trecho ou sem etapa não cria ficha: o passo 2 diz quem resolve (DECISÃO-524).
  const cadastros = obraParam && (trechos.length === 0 || etapas.length === 0) ? await cadastrosPendentes(obraParam) : [];

  return (
    <div className="max-w-[560px] mx-auto px-4 py-5 lg:py-6 space-y-4">
      <header>
        <h1 className="font-display text-app-h1 text-forest-ink">
          Nova ficha de ensaio
        </h1>
        <p className="text-app-body text-lichen mt-0.5">
          Escolha o trecho e a etapa, a classe do serviço e o ensaio — a
          ficha abre em rascunho já com o cabeçalho preenchido. Leitura de QR
          de equipamento é opcional.
        </p>
      </header>

      <NovaFichaWizard
        equipamentoInicial={equipamentoInicial}
        codigoInicial={codigoParam ?? null}
        obras={obras}
        trechos={trechos}
        etapas={etapas}
        tracos={tracos}
        feCodes={feCodes}
        obraSelecionada={obraParam ?? ""}
        cadastros={cadastros}
      />
    </div>
  );
}
