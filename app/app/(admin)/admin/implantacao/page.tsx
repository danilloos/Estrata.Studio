import Link from "next/link";
import { BaixarIcon, ExportarPlanilhaIcon } from "@/components/icons/acao";
import { z } from "@/lib/zod";
import { listProjetosOptions } from "@/lib/admin/queries";
import {
  lerMarcosParaParticao,
  listLotesComFaixas,
  listObrasComFaixas,
  listTiposObraCliente,
  resumoMalha,
} from "@/lib/malha/queries";
import { verificarParticao } from "@/lib/domain/malha/particao";
import { ETAPAS, etapaAtual, type Etapa } from "@/lib/domain/malha/etapa";
import { formatKmRange } from "@/lib/trecho/format";
import { lerConcessaoTrechos } from "@/lib/admin/trecho/queries";
import { NovoProjetoPanel } from "../projetos/NovoProjetoPanel";
import { ImportarMalha } from "./ImportarMalha";
import { ReimportarPlanilha } from "./ReimportarPlanilha";
import { EtapaLotes } from "./EtapaLotes";
import { EtapaObras } from "./EtapaObras";
import { EtapaSegmentos, EtapaRevisao } from "./EtapaSegmentos";

/**
 * `/admin/implantacao` — wizard Concessão → Malha → Lotes → Obras →
 * Segmentos → Revisão (T-169). Spec §T-169-Malha §9.
 *
 * Sem rascunho: cada etapa grava registro real e a etapa corrente é derivada
 * do banco (`etapaAtual`). A URL guarda só a concessão escolhida e, se o
 * usuário voltar a uma etapa concluída, qual etapa ele quer ver.
 *
 * f3/f4: Concessão e Malha · f5: Lotes · f6: Obras · f7: Segmentos e Revisão.
 */


export default async function ImplantacaoPage({
  searchParams,
}: {
  searchParams: Promise<{ concessao?: string; etapa?: string }>;
}) {
  const params = await searchParams;
  const concessoes = await listProjetosOptions();
  // Só vale concessão que a RLS entrega — id forjado na URL é ignorado.
  const concessao = z.string().guid().safeParse(params.concessao).success
    ? concessoes.find((c) => c.id === params.concessao) ?? null
    : null;

  const resumo = concessao ? await resumoMalha(concessao.id) : null;
  // Partição só existe com malha: lotes + marcos lidos uma vez e usados pelo
  // stepper (cobertura), pela etapa Lotes e pela etapa Obras (mapa + avisos).
  const lotes = concessao && resumo?.total ? await listLotesComFaixas(concessao.id) : [];
  const marcos = concessao && resumo?.total ? await lerMarcosParaParticao(concessao.id) : [];
  const particao = verificarParticao(
    marcos,
    lotes.flatMap((l) => l.faixas.map((f) => ({ ...f, lote: l.codigo })))
  );
  // Etapas Obras/Segmentos/Revisão (f6/f7): obras (com trechos) + tipos do
  // cliente. Com malha vazia, poupamos as leituras — não há o que fazer nelas
  // sem malha.
  const obras =
    concessao && resumo?.total ? await listObrasComFaixas(concessao.id) : [];
  const tiposCliente = concessao && resumo?.total ? await listTiposObraCliente() : [];
  const atual = etapaAtual({
    concessaoId: concessao?.id ?? null,
    marcos: resumo?.total ?? 0,
    coberturaPct: particao.coberturaPct,
    obras: obras.length,
    obrasSemSegmento: obras.filter((o) => o.trechos.length === 0).length,
  });

  // Etapa liberada = pré-requisito cumprido (as 6 já existem desde a f7): Malha só
  // pede concessão (é onde se importa); Lotes/Obras/Segmentos/Revisão pedem
  // malha importada — trabalham sobre os marcos. Etapa pedida na URL fora
  // disso é ignorada.
  const liberadas = ETAPAS.map((e) => e.chave).filter(
    (e) =>
      e === "concessao" ||
      e === "malha" ||
      (concessao && (resumo?.total ?? 0) > 0)
  );
  const pedida = liberadas.find((e) => e === params.etapa);
  const exibida: Etapa = pedida ?? (liberadas.includes(atual) ? atual : liberadas[liberadas.length - 1]);
  // T-281: a palavra do lote só importa na etapa Lotes.
  const rotuloLote =
    concessao && exibida === "lotes" ? (await lerConcessaoTrechos(concessao.id))?.rotulo_lote : undefined;

  return (
    <div>
      <header>
        <div className="pill-category inline-block">Implantação</div>
        <h1 className="mt-2.5 font-display text-app-h1 text-forest-ink">Configuração da concessão</h1>
        <p className="mt-1 text-app-body text-lichen max-w-2xl">
          Cadastre a malha rodoviária completa da concessão e depois divida-a em lotes, obras e
          segmentos. Cada etapa grava na hora — dá para parar e voltar depois.
        </p>
      </header>

      <Stepper atual={atual} exibida={exibida} liberadas={liberadas} concessaoId={concessao?.id ?? null} />

      <div className="mt-6">
        {exibida === "concessao" && (
          <EtapaConcessao concessoes={concessoes} escolhidaId={concessao?.id ?? null} />
        )}
        {exibida === "malha" && concessao && resumo && (
          <EtapaMalha concessao={concessao} resumo={resumo} />
        )}
        {exibida === "lotes" && concessao && (
          <EtapaLotes
            concessao={concessao}
            lotes={lotes}
            marcos={marcos}
            particao={particao}
            rotuloLote={rotuloLote}
          />
        )}
        {exibida === "obras" && concessao && (
          <EtapaObras
            concessao={concessao}
            obras={obras}
            tiposCliente={tiposCliente}
            lotes={lotes}
            marcos={marcos}
          />
        )}
        {exibida === "segmentos" && concessao && (
          <EtapaSegmentos concessao={concessao} obras={obras} lotes={lotes} marcos={marcos} />
        )}
        {exibida === "revisao" && concessao && resumo && (
          <EtapaRevisao
            concessao={concessao}
            resumo={resumo}
            particao={particao}
            obras={obras}
            lotes={lotes}
            tiposCliente={tiposCliente}
          />
        )}
      </div>
    </div>
  );
}

function Stepper({
  atual,
  exibida,
  liberadas,
  concessaoId,
}: {
  atual: Etapa;
  exibida: Etapa;
  liberadas: readonly Etapa[];
  concessaoId: string | null;
}) {
  const indiceAtual = ETAPAS.findIndex((e) => e.chave === atual);
  return (
    <nav aria-label="Etapas da implantação" className="mt-6">
      <ol className="flex flex-wrap gap-2">
        {ETAPAS.map((e, i) => {
          const disponivel = liberadas.includes(e.chave);
          const concluida = i < indiceAtual;
          const rotulo = `${i + 1}. ${e.rotulo}`;
          const classe = `inline-flex items-center gap-1.5 rounded-badge px-3 py-1.5 text-app-label ${
            e.chave === exibida
              ? "bg-forest-ink text-parchment"
              : disponivel
                ? "bg-paper elev-lattice text-forest-ink hover:bg-[rgba(0,31,31,0.04)]"
                : "bg-[rgba(0,31,31,0.03)] text-mist"
          }`;
          return (
            <li key={e.chave}>
              {disponivel ? (
                <Link
                  href={`/admin/implantacao?${new URLSearchParams({
                    ...(concessaoId ? { concessao: concessaoId } : {}),
                    etapa: e.chave,
                  })}`}
                  className={classe}
                  aria-current={e.chave === exibida ? "step" : undefined}
                >
                  {rotulo}
                  {concluida && <span aria-label="concluída">✓</span>}
                </Link>
              ) : (
                <span className={classe}>{rotulo}</span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

function EtapaConcessao({
  concessoes,
  escolhidaId,
}: {
  concessoes: { id: string; nome: string }[];
  escolhidaId: string | null;
}) {
  return (
    <section aria-labelledby="etapa-concessao">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 id="etapa-concessao" className="font-display text-app-h2 text-forest-ink">
            Qual concessão você vai configurar?
          </h2>
          <p className="mt-1 text-app-body text-lichen">
            Escolha uma concessão existente ou cadastre uma nova.
          </p>
        </div>
        <NovoProjetoPanel />
      </div>

      {concessoes.length === 0 ? (
        <p className="mt-4 text-app-body text-lichen">Nenhuma concessão cadastrada ainda.</p>
      ) : (
        <ul className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {concessoes.map((c) => (
            <li key={c.id}>
              <Link
                href={`/admin/implantacao?concessao=${c.id}`}
                className={`block rounded-card px-4 py-3 text-app-card ${
                  c.id === escolhidaId
                    ? "bg-forest-ink text-parchment"
                    : "bg-paper elev-lattice text-forest-ink hover:bg-[rgba(0,31,31,0.04)]"
                }`}
                aria-current={c.id === escolhidaId ? "true" : undefined}
              >
                {c.nome}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function EtapaMalha({
  concessao,
  resumo,
}: {
  concessao: { id: string; nome: string };
  resumo: Awaited<ReturnType<typeof resumoMalha>>;
}) {
  return (
    <div className="space-y-6">
      <section aria-labelledby="etapa-malha">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="etapa-malha" className="font-display text-app-h2 text-forest-ink">
              Malha rodoviária — {concessao.nome}
            </h2>
            <p className="mt-1 text-app-body text-lichen max-w-2xl">
              A malha é o sistema rodoviário completo da concessão, com um marco a cada 100 m.
              Os lotes serão fatias dela.
            </p>
          </div>
          <div className="flex flex-col items-end gap-1 text-app-label">
            <Link href="/admin/implantacao/ajuda-kmz" className="underline text-forest-ink">
              Como montar o KMZ
            </Link>
            <a href="/modelos/modelo-malha.kml" download className="inline-flex items-center gap-1.5 underline text-forest-ink">
              <BaixarIcon width={16} height={16} />
              Baixar modelo .kml
            </a>
          </div>
        </div>

        {resumo.total === 0 ? (
          <p className="mt-4 text-app-body text-lichen">Nenhum marco cadastrado nesta concessão.</p>
        ) : (
          <div className="mt-4 rounded-card bg-paper elev-lattice overflow-hidden">
            <table className="w-full border-collapse" data-testid="malha-resumo">
              <thead>
                <tr className="bg-forest-ink text-parchment text-left">
                  <th className="px-4 py-2.5 text-app-eyebrow font-mono uppercase tracking-[0.06em]">Rodovia</th>
                  <th className="px-4 py-2.5 text-app-eyebrow font-mono uppercase tracking-[0.06em]">Extensão (km)</th>
                  <th className="px-4 py-2.5 text-app-eyebrow font-mono uppercase tracking-[0.06em] text-right">Marcos</th>
                </tr>
              </thead>
              <tbody>
                {resumo.porRodovia.map((r) => (
                  <tr key={r.rodovia} className="data-border">
                    <td className="px-4 py-2.5 text-app-cell text-forest-ink">{r.rodovia}</td>
                    <td className="px-4 py-2.5 text-app-cell font-mono">{formatKmRange(r.kmMin, r.kmMax)}</td>
                    <td className="px-4 py-2.5 text-app-cell text-right tnum">{r.marcos.toLocaleString("pt-BR")}</td>
                  </tr>
                ))}
                <tr className="data-border font-medium">
                  <td className="px-4 py-2.5 text-app-cell" colSpan={2}>Total</td>
                  <td className="px-4 py-2.5 text-app-cell text-right tnum">{resumo.total.toLocaleString("pt-BR")}</td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </section>

      <ImportarMalha projetoId={concessao.id} enderecosExistentes={resumo.enderecos} />

      {resumo.total > 0 && (
        <section className="rounded-card bg-paper elev-lattice p-5" aria-labelledby="planilha-malha-titulo">
          <h2 id="planilha-malha-titulo" className="font-display text-app-h2 text-forest-ink">
            Metadados em planilha
          </h2>
          <p className="mt-1 text-app-body text-lichen max-w-2xl">
            Exporte a malha em Excel, edite os campos dos marcos e reimporte. Antes de gravar, você
            vê tudo o que vai mudar. Posição e endereço dos marcos só mudam pelo KMZ.
          </p>
          <a
            href={`/api/malha/${concessao.id}/export`}
            download
            className="btn btn-sm mt-3 inline-flex items-center gap-2"
          >
            <ExportarPlanilhaIcon width={20} height={20} />
            Exportar planilha (.xlsx)
          </a>
          <ReimportarPlanilha projetoId={concessao.id} />
        </section>
      )}
    </div>
  );
}
