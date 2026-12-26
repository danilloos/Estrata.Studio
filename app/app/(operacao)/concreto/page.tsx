/**
 * Tela: moldagens de concreto da concessão (corpos de prova moldados na obra, código CPC).
 * O cadastro é um painel flutuante (FormPanel). O laboratório lê a lista, mas não cadastra.
 */

import { ehSoLaboratorio, getActiveObraContext, podeEscreverConcessao } from "@/lib/auth";
import { listarMoldagens, nomesDasObras } from "@/lib/concreto/queries";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { MoldagemFormPanel } from "./MoldagemFormPanel";
import { MoldagemListagem, type MoldagemLinhaLista } from "./MoldagemListagem";

export default async function ConcretoPage() {
  // O laboratório não tem obra ativa: a RLS já limita a lista à concessão dele.
  const soLab = await ehSoLaboratorio();
  const projetoId = soLab ? null : (await getActiveObraContext()).projetoId;

  if (!soLab && !projetoId) {
    return (
      <div className="p-4 lg:p-6 max-w-[1400px] mx-auto">
        <EmptyState
          titulo="Esta obra não está ligada a uma concessão"
          descricao="As moldagens de concreto são por concessão. Escolha uma obra vinculada a uma concessão no seletor do topo."
        />
      </div>
    );
  }

  const [lista, podeRegistrar] = await Promise.all([
    listarMoldagens(projetoId),
    projetoId ? podeEscreverConcessao(projetoId) : Promise.resolve(false),
  ]);

  const moldagens = lista.ok ? lista.moldagens : [];
  const nomes = await nomesDasObras(moldagens.map((m) => m.obra_id));
  const linhas: MoldagemLinhaLista[] = moldagens.map((m) => ({
    id: m.id,
    codigo: m.codigo,
    dataMoldagem: m.data_moldagem,
    peca: m.peca_concretada,
    obra: nomes[m.obra_id] ?? null,
    fckMpa: m.fck_mpa,
    cilindros: m.concreto_cilindro.length,
    comFicha: m.concreto_cilindro.filter((c) => c.ficha_id !== null).length,
  }));

  return (
    <div className="space-y-5 p-4 lg:p-6 max-w-[1400px] mx-auto">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="pill-category inline-block">Laboratório</div>
          <h1 className="mt-2.5 font-display text-app-h1 text-forest-ink">Concreto moldado</h1>
          <p className="mt-1 text-app-body text-lichen max-w-2xl">
            Corpos de prova de concreto moldados na obra. Cada moldagem tem um código, e cada cilindro tem o seu número e a sua
            etiqueta, para ligar ao rompimento.
          </p>
        </div>
        {podeRegistrar && <MoldagemFormPanel />}
      </header>

      {!lista.ok ? (
        <ErrorState titulo="Não foi possível carregar as moldagens" descricao={lista.error} />
      ) : linhas.length === 0 ? (
        <EmptyState
          titulo="Nenhuma moldagem de concreto ainda"
          descricao={
            podeRegistrar
              ? "Cadastre a moldagem, informe a idade de cada cilindro e imprima as etiquetas. Depois, ligue cada cilindro à ficha de rompimento."
              : "Quando a obra cadastrar uma moldagem, ela aparece aqui para você ligar os cilindros às fichas de rompimento."
          }
        />
      ) : (
        <MoldagemListagem rows={linhas} />
      )}
    </div>
  );
}
