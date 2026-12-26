/**
 * Seção "Moldagens" da lista de fichas (`/fichas?categoria=concreto`): corpos de prova de concreto moldados na obra
 * (código CPC). Server Component; o cadastro é um painel flutuante (FormPanel). O laboratório lê, mas não cadastra.
 * Só a página de fichas chama isto, e só quando a categoria pedida é Concreto: as outras não leem moldagem do banco.
 */

import { podeEscreverConcessao } from "@/lib/auth";
import { listarMoldagens, nomesDasObras } from "@/lib/concreto/queries";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { MoldagemFormPanel } from "./MoldagemFormPanel";
import { MoldagemListagem, type MoldagemLinhaLista } from "./MoldagemListagem";

/**
 * `projetoId`: concessão da obra ativa. O laboratório não tem obra ativa (`soLab`, `projetoId` nulo): a RLS já limita
 * a lista à concessão dele.
 */
export async function MoldagensSecao({ projetoId, soLab }: { projetoId: string | null; soLab: boolean }) {
  if (!soLab && !projetoId) {
    return (
      <EmptyState
        titulo="Esta obra não está ligada a uma concessão"
        descricao="As moldagens de concreto são por concessão. Escolha uma obra vinculada a uma concessão no seletor do topo."
      />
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
    <section className="space-y-3" data-testid="moldagens-secao">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-sans font-bold text-forest-ink text-base">Moldagens</h2>
          <p className="mt-0.5 text-app-body text-lichen max-w-2xl">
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
    </section>
  );
}
