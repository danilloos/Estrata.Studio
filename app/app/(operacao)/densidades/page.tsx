/** Tela: densidades por material e estado. Valor da literatura até a obra confirmar o medido em campo (migration 0265). */

import { CadastroFlutuante } from "@/components/ui/CadastroFlutuante";
import { podeConfirmarDensidade, quemCancela, requireActiveObra, requireUser } from "@/lib/auth";
import { listDensidades } from "@/lib/densidade/queries";
import { CODIGO_RAP, densidadeDeHoje, ESTADO_INFO, ESTADOS_DENSIDADE, ESTADOS_DO_SALDO_RAP } from "@/lib/densidade/schema";
import { MATERIAL_PETREO_CATEGORIA_LABEL, type MaterialPetreoCategoria } from "@/lib/insumo/schema";
import { DensidadeFormPanel } from "./DensidadeFormPanel";
import { MaterialDensidades } from "./MaterialDensidades";

/** O fresado vem primeiro: é ele que forma o saldo em toneladas. */
const ORDEM: MaterialPetreoCategoria[] = ["reciclado_rap", "petreo", "solo_nobre"];

export default async function DensidadesPage() {
  await requireUser();
  const obraId = await requireActiveObra();
  const [materiais, podeConfirmar, podeCancelar] = await Promise.all([
    listDensidades(obraId),
    podeConfirmarDensidade(obraId),
    quemCancela(obraId),
  ]);
  const rap = materiais.find((m) => m.codigo === CODIGO_RAP);
  const semCampo = rap ? ESTADOS_DO_SALDO_RAP.filter((e) => densidadeDeHoje(rap, e)?.origem !== "campo") : [];

  return (
    <div className="p-4 lg:p-6 max-w-[1200px] mx-auto space-y-5" data-testid="densidades-page">
      <header className="flex items-start justify-between gap-4 flex-wrap">
        <div className="min-w-0 max-w-2xl">
          <h1 className="font-display text-app-h1 text-forest-ink">Densidades</h1>
          <p className="text-app-body text-lichen mt-1">
            O sistema usa a média da literatura até a obra informar o valor medido em campo. Valores em t/m³.
          </p>
        </div>
        {podeConfirmar && (
          <CadastroFlutuante
            title="Confirmar densidade"
            subtitle="Informe o valor medido nesta obra. Ele passa a valer no lugar da literatura."
            ctaLabel="+ Confirmar densidade"
            testId="densidade-cadastro"
          >
            <DensidadeFormPanel materiais={materiais.map(({ id, codigo, nome }) => ({ id, codigo, nome }))} />
          </CadastroFlutuante>
        )}
      </header>

      {semCampo.length > 0 && (
        <p className="rounded-md bg-status-warn-bg text-status-warn-text p-3 text-app-body" data-testid="densidades-aviso-rap">
          O saldo de fresado ainda usa a literatura. Falta confirmar em campo a densidade do fresado:{" "}
          {semCampo.map((e) => ESTADO_INFO[e].label.toLowerCase()).join(" e ")}.
        </p>
      )}

      <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-2 text-app-body">
        {ESTADOS_DENSIDADE.map((e) => (
          <div key={e}>
            <dt className="font-semibold text-forest-ink">{ESTADO_INFO[e].label}</dt>
            <dd className="text-lichen">{ESTADO_INFO[e].descricao}</dd>
          </div>
        ))}
      </dl>

      {ORDEM.map((categoria) => {
        const lista = materiais.filter((m) => m.categoria === categoria);
        if (lista.length === 0) return null;
        return (
          <section key={categoria} className="space-y-2">
            <h2 className="font-display text-app-h2 text-forest-ink">{MATERIAL_PETREO_CATEGORIA_LABEL[categoria]}</h2>
            <div className="border border-subtle rounded-md bg-paper divide-y divide-subtle">
              {lista.map((m) => (
                <MaterialDensidades
                  key={m.id}
                  material={m}
                  aberto={m.codigo === CODIGO_RAP}
                  cancelaveis={m.medidas.filter((d) => !d.cancelado_em && podeCancelar(d.criado_por)).map((d) => d.id)}
                />
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
