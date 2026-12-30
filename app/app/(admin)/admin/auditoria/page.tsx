import { SetaIcon } from "@/components/icons/sinais";
import Link from "next/link";
import { FiltrarIcon } from "@/components/icons/acao";
import {
  AUDITORIA_POR_PAGINA,
  listAuditoria,
  listAutoresAuditoria,
  listEntidadesAuditadas,
} from "@/lib/admin/queries";
import { calcularDiff, descreverAdministrador, descreverEvento, descreverVinculo } from "@/lib/admin/schema";
import { agruparGemeas } from "@/lib/admin/auditoria_gemeas";
import { FUSO_PADRAO, formatTimestamp } from "@/lib/domain/format";
import { getAdminContext } from "@/lib/admin/queries";
import { filtroDeAuditoria, queryDeAuditoria, type AuditoriaParams } from "@/lib/admin/auditoria_filtro";
import { listAssuncoes } from "@/lib/platform/queries";
import { TrilhaAssuncoes } from "@/components/platform/TrilhaAssuncoes";

const ACAO_LABEL: Record<string, string> = {
  INSERT: "criação",
  UPDATE: "alteração",
  DELETE: "remoção",
  EVENTO: "evento",
};

const ACAO_PASTEL: Record<string, string> = {
  INSERT: "bg-section-chain text-chart-olive",
  UPDATE: "bg-section-lab text-chart-iris",
  DELETE: "bg-status-block-bg text-status-block-text",
  EVENTO: "bg-section-overview text-forest-ink",
};

type SearchParams = AuditoriaParams;

/**
 * `/admin/auditoria` — trilha imutável (T-77), com diff antes/depois.
 *
 * Filtros via query string (progressive enhancement — funciona sem JS,
 * mesmo padrão de `/pendencias`). Paginação server-side: a tabela pode
 * crescer sem limite, `range()` no Postgres evita carregar tudo.
 */
export default async function AdminAuditoriaPage(
  props: {
    searchParams: Promise<SearchParams>;
  }
) {
  const searchParams = await props.searchParams;
  const pagina = Math.max(1, Number(searchParams.pagina ?? "1") || 1);
  const filtro = filtroDeAuditoria(searchParams);

  const ctx = await getAdminContext();
  const [{ linhas, total }, entidades, autores, assuncoes] = await Promise.all([
    listAuditoria({
      ...filtro,
      pagina,
      porPagina: AUDITORIA_POR_PAGINA,
    }),
    listEntidadesAuditadas(),
    listAutoresAuditoria(),
    // T-262: acessos da VDC (Master Admin) a este cliente; a RLS só entrega ao admin do cliente e aos Masters.
    ctx?.tenantId ? listAssuncoes({ tenantId: ctx.tenantId }) : Promise.resolve([]),
  ]);

  const totalPaginas = Math.max(1, Math.ceil(total / AUDITORIA_POR_PAGINA));

  function hrefComFiltro(patch: Partial<SearchParams>): string {
    return queryDeAuditoria({ ...searchParams, ...patch });
  }

  return (
    <div>
      <h1 className="font-display text-app-h1 text-forest-ink">
        Trilha com diff antes/depois
      </h1>
      <p className="mt-1 text-app-body text-lichen max-w-2xl">
        Imutável — toda escrita em app_user, tenant, projeto, membership e
        platform_admin. {total} registro{total === 1 ? "" : "s"} nesse escopo.
      </p>

      <form className="mt-6 flex flex-wrap items-end gap-3" action="/admin/auditoria">
        <label>
          <span className="block text-app-label text-lichen mb-1">Entidade</span>
          <select
            name="entidade"
            defaultValue={searchParams.entidade ?? ""}
            className="px-3 py-2 rounded-input border border-data text-app-body"
          >
            <option value="">Todas</option>
            {entidades.map((e) => (
              <option key={e} value={e}>
                {e}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="block text-app-label text-lichen mb-1">Ação</span>
          <select
            name="acao"
            defaultValue={searchParams.acao ?? ""}
            className="px-3 py-2 rounded-input border border-data text-app-body"
          >
            <option value="">Todas</option>
            <option value="INSERT">Criação</option>
            <option value="UPDATE">Alteração</option>
            <option value="DELETE">Remoção</option>
            <option value="EVENTO">Evento de acesso</option>
          </select>
        </label>
        <label>
          <span className="block text-app-label text-lichen mb-1">Usuário</span>
          <select
            name="usuario"
            defaultValue={filtro.userId ?? ""}
            className="px-3 py-2 rounded-input border border-data text-app-body max-w-[16rem]"
          >
            <option value="">Todos</option>
            {autores.map((u) => (
              <option key={u.id} value={u.id}>
                {u.nome}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="block text-app-label text-lichen mb-1">De (horário de Brasília)</span>
          <input
            type="date"
            name="de"
            defaultValue={filtro.desde ? searchParams.de : ""}
            className="px-3 py-2 rounded-input border border-data text-app-body"
          />
        </label>
        <label>
          <span className="block text-app-label text-lichen mb-1">Até (horário de Brasília)</span>
          <input
            type="date"
            name="ate"
            defaultValue={filtro.ate ? searchParams.ate : ""}
            className="px-3 py-2 rounded-input border border-data text-app-body"
          />
        </label>
        <button type="submit" className="btn btn-outline btn-sm inline-flex items-center gap-2 whitespace-nowrap">
          <FiltrarIcon width={20} height={20} />
          Filtrar
        </button>
      </form>

      <div className="mt-6 flex flex-col gap-2">
        {linhas.length === 0 && (
          <p className="text-app-body text-lichen">Nenhum registro para este filtro.</p>
        )}
        {agruparGemeas(linhas).map(({ linha: l, tecnicas }) => {
          const evento = l.acao === "EVENTO" ? descreverEvento(l.depois) : null;
          const vinculo = evento ? (descreverVinculo(l.autor_nome, l.depois) ?? descreverAdministrador(l.autor_nome, l.depois)) : null;
          const diffs = evento ? [] : calcularDiff(l.antes, l.depois);
          return (
            <div key={l.id} className="rounded-sm bg-paper data-border px-4 py-3">
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-mono text-app-eyebrow text-lichen">
                  {formatTimestamp(l.ts, FUSO_PADRAO)}
                </span>
                <span className="min-w-0 wrap-anywhere text-app-label font-medium text-forest-ink">
                  {l.autor_nome ?? "sistema"}
                </span>
                <span
                  className={`font-mono text-app-eyebrow px-2 py-0.5 rounded-badge ${ACAO_PASTEL[l.acao]}`}
                >
                  {l.entidade_tipo} · {ACAO_LABEL[l.acao]}
                </span>
                <span className="ml-auto font-mono text-app-eyebrow text-mist">
                  {l.entidade_id?.slice(0, 8) ?? "—"}
                </span>
              </div>
              {evento && (
                <div className="mt-2 pl-1 wrap-anywhere text-app-body text-forest-ink" data-evento-acesso>
                  <span className="font-medium">{evento.titulo}</span>
                  {evento.alvo && !vinculo && <span> para {evento.alvo}</span>}
                  {vinculo && <p className="text-app-cell text-forest-ink" data-evento-vinculo>{vinculo}</p>}
                  {evento.justificativa && (
                    <p className="text-app-cell text-lichen">Justificativa: {evento.justificativa}</p>
                  )}
                  {/* A linha técnica do gatilho nasceu na mesma transação: fica como detalhe do evento, nunca apagada. */}
                  {tecnicas.length > 0 && (
                    <details className="mt-1" data-registro-tecnico>
                      <summary className="cursor-pointer text-app-label text-lichen">Ver registro técnico</summary>
                      {tecnicas.map((t) => (
                        <div key={t.id} className="mt-1 font-mono text-app-eyebrow text-lichen">
                          <span className="">
                            {t.entidade_tipo} · {ACAO_LABEL[t.acao]}
                          </span>
                          {calcularDiff(t.antes, t.depois).map((d) => (
                            <div key={d.campo} className="text-app-cell">
                              <span>{d.campo}: </span>
                              {d.antes !== null && <span className="line-through">{d.antes}</span>}
                              {d.antes !== null && d.depois !== null && <span> → </span>}
                              {d.depois !== null && <span>{d.depois}</span>}
                            </div>
                          ))}
                        </div>
                      ))}
                    </details>
                  )}
                </div>
              )}
              {diffs.length > 0 && (
                <div className="mt-2 flex flex-col gap-1 pl-1">
                  {diffs.map((d) => (
                    <div key={d.campo} className="text-app-cell font-mono">
                      <span className="text-lichen">{d.campo}: </span>
                      {d.antes !== null && (
                        <span className="text-status-block-text line-through">
                          {d.antes}
                        </span>
                      )}
                      {d.antes !== null && d.depois !== null && (
                        <span className="text-mist"> → </span>
                      )}
                      {d.depois !== null && (
                        <span className="text-status-ok-text">{d.depois}</span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <TrilhaAssuncoes
        titulo="Acessos da VDC"
        descricao="Quando alguém da VDC (Master Admin) entrou neste cliente, por quê e até quando."
        linhas={assuncoes}
        agoraMs={Date.now()}
      />

      {totalPaginas > 1 && (
        <div className="mt-6 flex items-center gap-3 font-mono text-app-eyebrow">
          <Link
            href={hrefComFiltro({ pagina: String(Math.max(1, pagina - 1)) })}
            className={`inline-flex min-h-11 items-center gap-1 ${pagina <= 1 ? "pointer-events-none text-mist" : "text-accent-700"}`}
          >
            <SetaIcon para="esquerda" />
            anterior
          </Link>
          <span className="text-lichen">
            {pagina} de {totalPaginas}
          </span>
          <Link
            href={hrefComFiltro({
              pagina: String(Math.min(totalPaginas, pagina + 1)),
            })}
            className={`inline-flex min-h-11 items-center gap-1 ${pagina >= totalPaginas ? "pointer-events-none text-mist" : "text-accent-700"}`}
          >
            próxima
            <SetaIcon />
          </Link>
        </div>
      )}
    </div>
  );
}
