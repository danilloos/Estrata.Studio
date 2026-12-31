/** Tela — Uma amostra (migration 0254): dados da coleta, chegada ao laboratório, decisão do gestor e fichas de ensaio. */

import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import {
  ehSoLaboratorio,
  getActiveObraId,
  podeCancelarRemessa,
  podeEscrever,
  podePreencherFicha,
  podeReceberRemessa,
  podeRegistrarAmostra,
  podeVerFichas,
  requireUser,
} from "@/lib/auth";
import { lerAmostra, lerHistorico, type AmostraLinha } from "@/lib/amostra_campo/queries";
import { ENSAIO_ROTULO, exigeFoto, MATERIAL_ROTULO, rotuloOrigem } from "@/lib/domain/amostra/amostra";
import { formatDecimalAte } from "@/lib/domain/format";
import { dataHora, paraCampoLocal } from "@/lib/domain/testemunho/extracao";
import { FICHA_STATUS_LABEL, type FichaStatus } from "@/lib/ficha/status";
import { lerAmostraDeJazida } from "@/lib/jazida_amostragem/queries";
import { listLaboratorios } from "@/lib/laboratorio/queries";
import { HistoricoChegada } from "@/components/amostra/HistoricoChegada";
import { SeloAmostra } from "@/components/amostra/SeloAmostra";
import { ImprimirIcon } from "@/components/icons/acao";
import { BackLink } from "@/components/ui/BackLink";
import { DetailField } from "@/components/ui/DetailField";
import { ErrorState } from "@/components/ui/ErrorState";
import { AbrirFicha, CancelarAmostra, CorrigirDados, DecidirAmostra, RegistrarChegada } from "./MudarAmostra";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const cartao = "rounded-card bg-section-registry elev-lattice p-4 lg:p-5";
const link = "inline-flex min-h-[44px] items-center text-app-body font-semibold text-forest-ink tnum underline underline-offset-2";

/** Quem registrou ou o escritório da obra, enquanto a amostra não saiu nem virou ficha. O banco confere de novo. */
async function podeCorrigir(a: AmostraLinha, userId: string): Promise<boolean> {
  if (a.situacao !== "registrada") return false;
  return (await podeEscrever(a.obraId)) || (a.criadoPor === userId && (await podeRegistrarAmostra(a.obraId)));
}

export default async function AmostraPage(props: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  const [{ id }, { qr }] = await Promise.all([props.params, props.searchParams]);
  if (!UUID.test(id)) notFound();
  const [r, historico] = await Promise.all([lerAmostra(id), lerHistorico(id)]);
  if (r.ok && !r.amostra) {
    // O QR da etiqueta de amostra de jazida também aponta para cá.
    const deJazida = await lerAmostraDeJazida(id);
    if (deJazida) redirect(`/jazidas/${deJazida.jazidaId}`);
    notFound();
  }
  if (!r.ok || !r.amostra || !historico) {
    return (
      <div className="p-4 lg:p-6 max-w-[1400px] mx-auto">
        <ErrorState titulo="Não foi possível carregar a amostra" descricao={r.ok ? "Atualize a página." : r.error} />
      </div>
    );
  }
  const a = r.amostra;
  const { registros, fichas } = historico;
  const viva = a.situacao !== "cancelada";
  const [soLaboratorio, obraAtiva, gestor, recebe, corrige, preenche, verFichas] = await Promise.all([
    ehSoLaboratorio(),
    getActiveObraId(),
    viva ? podeCancelarRemessa(a.projetoId) : false,
    viva ? podeReceberRemessa(a.projetoId) : false,
    fichas.length === 0 && podeCorrigir(a, user.id),
    podePreencherFicha(a.obraId),
    podeVerFichas(a.obraId),
  ]);
  const laboratorios = corrige && !soLaboratorio && !a.registradaPeloLaboratorio ? await listLaboratorios() : null;
  const validada = fichas.some((f) => f.status === "validado");
  const atual = registros[0];
  // A ficha do escritório abre só com a obra dela ativa; a do laboratório não depende da obra ativa.
  const outraObra = !soLaboratorio && obraAtiva !== a.obraId;
  const abreFicha = preenche && !outraObra && a.situacao === "recebida";
  const ensaios = [...new Set([...a.ensaios, ...fichas.map((f) => f.fe)])];

  return (
    <div className="space-y-5 p-4 lg:p-6 max-w-[1400px] mx-auto">
      <BackLink href="/amostras" label="Amostras" />
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="font-display text-app-h1 text-forest-ink">Amostra {a.codigo}</h1>
          <SeloAmostra situacao={a.situacao} />
        </div>
        {viva && (
          <div className="flex flex-wrap gap-2">
            {gestor && <CancelarAmostra amostraId={a.id} codigo={a.codigo} />}
            {corrige && (
              <CorrigirDados
                amostraId={a.id}
                inicial={{
                  material: a.material,
                  origem: a.origem,
                  local: a.local,
                  massa: formatDecimalAte(a.massaKg, 3),
                  colhidaEm: paraCampoLocal(a.colhidaEm),
                  laboratorioId: a.laboratorioId,
                  ensaios: a.ensaios,
                }}
                laboratorios={laboratorios?.filter((l) => l.ativo || l.id === a.laboratorioId).map((l) => ({ id: l.id, nome: l.nome })) ?? null}
              />
            )}
            <Link href={`/etiquetas/amostra?amostra=${a.id}`} className="btn btn-outline btn-sm inline-flex items-center gap-2 whitespace-nowrap min-h-[44px]">
              <ImprimirIcon aria-hidden="true" />
              Imprimir etiqueta
            </Link>
          </div>
        )}
      </header>

      {!viva && (
        <section className={cartao} aria-label="Cancelamento">
          <h2 className="font-display text-app-card text-forest-ink">Amostra cancelada</h2>
          <p className="mt-1 text-app-body text-forest-ink wrap-break-word">{a.cancelamentoMotivo}</p>
        </section>
      )}

      <section className={cartao} aria-label="Dados da coleta">
        <h2 className="font-display text-app-card text-forest-ink">Coleta</h2>
        <dl className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <DetailField label="Material" value={MATERIAL_ROTULO[a.material]} />
          <DetailField label="Onde foi colhida" value={rotuloOrigem(a.material, a.origem)} sub={a.local} />
          <DetailField label="Quantidade" value={`${formatDecimalAte(a.massaKg, 3)} kg`} />
          <DetailField label="Data e hora da coleta" value={dataHora(a.colhidaEm)} />
          <DetailField label="Obra" value={a.obra} />
          {a.laboratorio && <DetailField label="Laboratório de destino" value={a.laboratorio} />}
          <DetailField label="Registrada em" value={dataHora(a.criadoEm)} sub={a.registradaPeloLaboratorio ? "Pelo laboratório, na chegada" : null} />
        </dl>
        {a.envioId && (
          <Link href={`/amostras/envios/${a.envioId}`} className={`${link} mt-2`}>
            Envio {a.envioCodigo}
          </Link>
        )}
      </section>

      <section className={`${cartao} flex flex-wrap items-start justify-between gap-4`} aria-label="Chegada ao laboratório">
        <div className="min-w-0 flex-1 basis-60 space-y-2">
          <h2 className="font-display text-app-card text-forest-ink">Chegada ao laboratório</h2>
          <HistoricoChegada registros={registros} />
        </div>
        <div className="flex flex-wrap gap-2">
          {gestor && atual && exigeFoto(atual.chegada) && !validada && <DecidirAmostra amostraId={a.id} recebimentoId={atual.id} codigo={a.codigo} atual={atual.decisao?.tipo ?? null} />}
          {recebe && !validada && <RegistrarChegada amostraId={a.id} codigo={a.codigo} anterior={atual ? { temFoto: atual.fotoUrl !== null, porQr: atual.porQr } : null} peloQr={qr === "1"} />}
        </div>
      </section>

      <section className={cartao} aria-label="Ensaios">
        <h2 className="font-display text-app-card text-forest-ink">Ensaios</h2>
        {preenche && a.situacao === "recebida" && (
          <p className="mt-1 text-app-body text-lichen max-w-2xl">
            {outraObra ? `Para abrir as fichas, escolha a obra ${a.obra ?? "da amostra"} no seletor do topo.` : "A ficha abre com obra, local e data da coleta preenchidos. O laudo mostra o código da amostra."}
          </p>
        )}
        <ul className="mt-2 divide-y divide-border-subtle">
          {ensaios.map((fe) => {
            const daqui = fichas.filter((f) => f.fe === fe);
            return (
              <li key={fe} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2">
                <div className="min-w-0">
                  <p className="text-app-body font-semibold text-forest-ink">{ENSAIO_ROTULO[fe] ?? fe}</p>
                  {!a.ensaios.includes(fe) && <p className="text-app-label text-lichen">Não estava no pedido</p>}
                  {daqui.map((f) => {
                    const texto = `${f.codigo} (${FICHA_STATUS_LABEL[f.status as FichaStatus] ?? f.status})`;
                    return verFichas && !outraObra ? (
                      <Link key={f.id} href={`/fichas/${f.id}`} className={`${link} mr-4`}>
                        {texto}
                      </Link>
                    ) : (
                      <p key={f.id} className="text-app-label text-forest-ink tnum">
                        {texto}
                      </p>
                    );
                  })}
                </div>
                {abreFicha && daqui.every((f) => f.status === "descartado") && (
                  <AbrirFicha amostraId={a.id} fe={fe}>
                    Abrir ficha
                  </AbrirFicha>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
