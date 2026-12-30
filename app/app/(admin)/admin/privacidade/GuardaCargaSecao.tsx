import { FUSO_PADRAO } from "@/lib/domain/format";
import { comecaEm, ESPERA_DIAS, type GuardaCarga } from "@/lib/lgpd/guarda_carga";
import { GuardaCargaPanel } from "./GuardaCargaPanel";

const dataBr = (d: Date) => d.toLocaleDateString("pt-BR", { timeZone: FUSO_PADRAO });

/** Prazo de guarda das cargas em `/admin/privacidade`. `guarda` nula: a leitura falhou; `vencidas` nula: a contagem falhou ou não há prazo. */
export function GuardaCargaSecao({ guarda, vencidas }: { guarda: GuardaCarga | null; vencidas: number | null }) {
  return (
    <section className="mt-6 rounded-card bg-paper p-5 elev-lattice" data-testid="guarda-carga">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <h2 className="font-display text-app-h2 text-forest-ink">Prazo de guarda das cargas</h2>
        {guarda && <GuardaCargaPanel key={guarda.anos ?? 0} anos={guarda.anos} />}
      </div>
      {!guarda ? (
        <p className="mt-2 text-app-body text-status-warn-text">Não foi possível ler o prazo agora. Atualize a página.</p>
      ) : guarda.anos === null || guarda.desde === null ? (
        <p className="mt-2 text-app-body text-status-warn-text">
          Nenhum prazo definido. Nada é apagado: a localização e o contato do motorista ficam guardados sem data para sair.
        </p>
      ) : (
        <Vigente anos={guarda.anos} inicio={comecaEm(guarda.desde)} vencidas={vencidas} />
      )}
      <div className="mt-3 max-w-2xl space-y-2 text-app-body text-lichen">
        <p>
          Quando a carga passa do prazo, o sistema apaga a posição lida pelo celular na saída e na descarga, o nome e o
          telefone do motorista. O histórico de alterações também perde esses dados.
        </p>
        <p>
          Ficam guardados: placa, peso, temperaturas, destino, resultado da conferência de local e as fotos com a estampa. A
          estampa da foto pode mostrar a posição.
        </p>
        <p>Referência para escolher: o tempo da concessão somado à garantia das obras. Confirme com o jurídico da empresa.</p>
      </div>
    </section>
  );
}

function Vigente({ anos, inicio, vencidas }: { anos: number; inicio: Date; vencidas: number | null }) {
  const prazo = `${anos} ${anos === 1 ? "ano" : "anos"}`;
  const esperando = inicio.getTime() > Date.now();
  return (
    <div className="mt-2 space-y-1 text-app-body text-forest-ink">
      <p>
        Prazo de {prazo} a partir da data da carga.{" "}
        {esperando
          ? `Começa a valer em ${dataBr(inicio)}, ${ESPERA_DIAS} dias depois de salvo.`
          : `Em vigor desde ${dataBr(inicio)}. O sistema confere uma vez por dia.`}
      </p>
      {vencidas !== null && vencidas > 0 && (
        <p className={esperando ? "text-status-warn-text" : undefined}>
          {vencidas === 1 ? "1 saída de carga já passou do prazo" : `${vencidas.toLocaleString("pt-BR")} saídas de carga já passaram do prazo`}{" "}
          e {vencidas === 1 ? "perde" : "perdem"} esses dados {esperando ? "nessa data" : "na próxima conferência"}.
        </p>
      )}
    </div>
  );
}
