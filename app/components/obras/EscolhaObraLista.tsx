"use client";

import { SITUACAO_LABEL, type ObraEscolha } from "@/lib/domain/obra/escolha";
import { subtituloObra } from "@/lib/domain/obra/rotulo";
import { ROTULO_PROVISORIA } from "@/lib/domain/obra/localizacao";
import { IconeUi } from "./IconeUi";
import { entrarNaObraDoForm } from "@/lib/obra/entrar_form";
import { ROLE_LABEL as ROLE_LABEL_PAPEL } from "@/lib/admin/schema";

export interface EscolhaObraListaProps {
  obras: ObraEscolha[];
  total: number;
  destacada: string | null;
  onDestacar: (id: string | null) => void;
  onEntrar: (id: string) => void;
  entrando: string | null;
  erro: string | null;
  onLimpar: () => void;
  /** T-281: número de acessos de cada obra (por id); mostra "+N acessos". */
  acessos?: Record<string, number>;
  /** T-281: linha acima do cabeçalho com o nível atual (ex.: "TH20 · BR-116/BA km 270,0–289,9"). */
  contexto?: string;
  /** T-281: texto quando a lista está vazia. */
  vazio?: string;
  /** T-282: [singular, plural] do cabeçalho; padrão obra/obras ("2 de 3 acessos" no nível do pacote). */
  substantivo?: readonly [string, string];
  /** T-282: linha do pacote de acessos do trecho depois das obras; "Ver acessos" abre o nível do pacote. */
  pacote?: { titulo: string; resumo: string; onVer: () => void };
  /** Para onde "Entrar" leva quando o envio é do formulário nativo (antes de a tela carregar). */
  destino?: string;
}

// Rótulos de papel vêm de lib/admin/schema (fonte única); `visualizador` é a chave antiga de `leitor`.
export const ROLE_LABEL: Record<string, string> = {
  ...ROLE_LABEL_PAPEL,
  visualizador: ROLE_LABEL_PAPEL.leitor,
};

/** Barra à esquerda do cartão destacado: cresce do centro, só `transform` (T-216, §Home-Obras §16.4). */
const BARRA_DESTAQUE =
  "before:absolute before:inset-y-0 before:left-0 before:w-[3px] before:bg-forest-ink before:content-[''] " +
  "before:scale-y-0 before:transition-transform before:duration-state before:ease-lattice " +
  "motion-reduce:before:transition-none data-[destacada=true]:before:scale-y-100";
const SETA_ENTRAR =
  "text-accent-300 transition-transform duration-state ease-lattice motion-reduce:transition-none group-hover/entrar:translate-x-0.5";

export function EscolhaObraLista({
  obras, total, destacada, onDestacar, onEntrar, entrando, erro, onLimpar, acessos, contexto,
  vazio = "Nenhuma obra com esses filtros", substantivo = ["obra", "obras"], pacote, destino = "/home",
}: EscolhaObraListaProps) {
  return (
    <section aria-label="Obras">
      {contexto && <p className="mb-1 text-[11.5px] text-lichen">{contexto}</p>}
      <h2 tabIndex={-1} className="text-[13px] font-bold text-forest-ink mb-2.5">{`${obras.length} de ${total} ${total === 1 ? substantivo[0] : substantivo[1]}`}</h2>

      {obras.length === 0 ? (
        <div className="text-[12.5px] text-lichen">
          <p className="mb-2">{vazio}</p>
          <button
            type="button"
            onClick={onLimpar}
            className="inline-flex min-h-[44px] items-center gap-1.5 px-3 border border-data rounded-lg text-forest-ink transition-colors duration-state ease-lattice motion-reduce:transition-none hover:bg-accent-50 active:scale-[0.97]"
          >
            <IconeUi nome="limpar" />
            Limpar filtros
          </button>
        </div>
      ) : (
        <ul className="flex flex-col gap-2.5 list-none p-0 m-0">
          {obras.map((o) => (
            <li
              key={o.id}
              data-obra-item={o.id}
              data-destacada={destacada === o.id ? "true" : undefined}
              onMouseEnter={() => onDestacar(o.id)}
              onMouseLeave={() => onDestacar(null)}
              className={`relative flex items-center gap-3 overflow-hidden px-3.5 py-3 border border-data rounded-lg transition-colors duration-state ease-lattice motion-reduce:transition-none data-[destacada=true]:border-forest-ink data-[destacada=true]:bg-accent-50 ${BARRA_DESTAQUE}`}
            >
              <div className="flex flex-col gap-[3px] min-w-0 flex-1">
                <span className="text-[13.5px] font-semibold text-forest-ink wrap-break-word">{o.nome}</span>
                <span className="text-[11.5px] text-lichen truncate">
                  {SITUACAO_LABEL[o.situacao]}
                  {o.codigo ? ` · ${o.codigo}` : ""} · {o.projeto_nome}
                </span>
                <span className="text-[11.5px] text-lichen wrap-break-word">{subtituloObra(o)}</span>
                <span className="text-[11.5px] text-lichen">{ROLE_LABEL[o.role] ?? o.role}</span>
                {o.localizacao === "provisoria" && (
                  <span className="text-[11.5px] font-medium text-saffron">{ROTULO_PROVISORIA}</span>
                )}
                {(acessos?.[o.id] ?? 0) > 0 && (
                  <span className="text-[11.5px] font-medium text-forest-ink">
                    {`+${acessos![o.id]} ${acessos![o.id] === 1 ? "acesso" : "acessos"}`}
                  </span>
                )}
              </div>
              {/* Formulário nativo: o toque antes de a parte interativa carregar entra na obra mesmo assim
                  (o navegador envia sozinho). Depois de carregar, o onSubmit cancela o envio e usa o caminho da tela. */}
              <form
                action={entrarNaObraDoForm}
                onSubmit={(e) => { e.preventDefault(); onEntrar(o.id); }}
                className="shrink-0"
              >
                <input type="hidden" name="obraId" value={o.id} />
                <input type="hidden" name="destino" value={destino} />
                <button
                  type="submit"
                  aria-label={`Entrar na obra ${o.nome}`}
                  disabled={entrando !== null}
                  onFocus={() => onDestacar(o.id)}
                  onBlur={() => onDestacar(null)}
                  aria-busy={entrando === o.id}
                  className="btn btn-fill btn-sm group/entrar inline-flex min-h-[44px] items-center gap-1.5 disabled:opacity-60"
                >
                  Entrar
                  {entrando === o.id ? (
                    <IconeUi nome="carregando" className="animate-spin text-accent-300 motion-reduce:animate-none" />
                  ) : (
                    <IconeUi nome="seta" className={SETA_ENTRAR} />
                  )}
                </button>
              </form>
            </li>
          ))}
          {pacote && (
            <li data-pacote-item className="flex items-center gap-3 px-3.5 py-3 border border-data rounded-lg">
              <div className="flex flex-col gap-[3px] min-w-0 flex-1">
                <span className="text-[13.5px] font-semibold text-forest-ink wrap-break-word">{pacote.titulo}</span>
                <span className="text-[11.5px] text-lichen wrap-break-word">{pacote.resumo}</span>
              </div>
              <button type="button" onClick={pacote.onVer}
                className="btn btn-outline btn-sm group/entrar inline-flex min-h-[44px] shrink-0 items-center gap-1.5">
                Ver acessos
                <IconeUi nome="seta" className={SETA_ENTRAR} />
              </button>
            </li>
          )}
        </ul>
      )}

      {erro && (
        <p role="alert" className="text-[12.5px] text-status-block-dot mt-3">{erro}</p>
      )}
    </section>
  );
}
