"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { salvarTenantAction } from "@/lib/admin/tenant/actions";
import type { AdminActionState } from "@/lib/admin/_shared";
import { useTrocarCliente } from "@/lib/hooks/useTrocarCliente";
import { MotivoAssuncaoDialog } from "@/components/platform/MotivoAssuncaoDialog";
import type { TenantRow } from "@/lib/admin/schema";
import { avisoDeSituacao, COR_PADRAO } from "@/lib/theme/acento";
import { lerLogo } from "@/lib/theme/coresDaLogo";
import { LogoUploadPanel } from "./LogoUploadPanel";
import { SalvarIcon } from "@/components/icons/acao";

/**
 * Form de edição de concessão + botão "Assumir este tenant".
 *
 * Segue o padrão manual `useState` pending do resto do app (React 18 —
 * `useActionState`/`startTransition(async)` são armadilha conhecida, ver
 * EquipamentoFormPanel).
 */
export function TenantFormPanel({
  tenant,
  isOwnTenant,
  prazoNcAutomaticaDias,
  prazoContestacaoDias,
  podeEditarPrazoNc = false,
  soEmpresa = false,
}: {
  tenant: TenantRow;
  isOwnTenant: boolean;
  /** 0230: prazo atual da NC automática. `undefined` = o banco ainda não tem a coluna: o campo não aparece. */
  prazoNcAutomaticaDias?: number;
  /** 0242: prazo para responder contestação de NC. `undefined` = banco sem a coluna: o campo não aparece. */
  prazoContestacaoDias?: number;
  /** Só o administrador do cliente muda o prazo (a action repete a regra). */
  podeEditarPrazoNc?: boolean;
  /** Tela "Minha empresa": esconde o que só o Master muda (slug, status, versões e assumir); a action repete a regra. */
  soEmpresa?: boolean;
}) {
  const router = useRouter();
  const [nome, setNome] = useState(tenant.nome);
  const [slug, setSlug] = useState(tenant.slug);
  const [cnpj, setCnpj] = useState(tenant.cnpj ?? "");
  const [status, setStatus] = useState(tenant.status);
  const [maxVersoes, setMaxVersoes] = useState(tenant.max_versoes_restauraveis);
  const [endereco, setEndereco] = useState(tenant.endereco ?? "");
  const [municipio, setMunicipio] = useState(tenant.municipio ?? "");
  const [uf, setUf] = useState(tenant.uf ?? "");
  const [cep, setCep] = useState(tenant.cep ?? "");
  const [politicaNome, setPoliticaNome] = useState(tenant.politica_qualidade_nome ?? "");
  const [politicaCodigo, setPoliticaCodigo] = useState(tenant.politica_qualidade_codigo ?? "");
  const [cor, setCor] = useState(tenant.cor_acento);
  const avisoCor = avisoDeSituacao(cor);
  // As outras cores da marca ficam à mão, para trocar a que o sistema escolheu.
  const [coresLogo, setCoresLogo] = useState<string[]>([]);
  useEffect(() => {
    if (!tenant.logo_url) return;
    let vale = true;
    fetch(tenant.logo_url)
      .then((r) => r.blob())
      .then(lerLogo)
      .then((logo) => vale && setCoresLogo(logo.cores))
      .catch(() => undefined);
    return () => {
      vale = false;
    };
  }, [tenant.logo_url]);
  const [prazoNc, setPrazoNc] = useState(prazoNcAutomaticaDias ?? 7);
  const [prazoContestacao, setPrazoContestacao] = useState(prazoContestacaoDias ?? 7);

  const [state, setState] = useState<AdminActionState | null>(null);
  const [pending, setPending] = useState(false);
  // T-262: assumir pede o motivo (diálogo); o hook troca e leva a /obras.
  const { trocar, pending: assumindo, erro: erroAssumir, alvo, confirmarMotivo, cancelarMotivo } = useTrocarCliente();

  const fieldError = (field: string) =>
    state && !state.ok ? state.fieldErrors?.[field] : undefined;

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    void (async () => {
      try {
        const result = await salvarTenantAction(tenant.id, {
          nome,
          slug,
          cnpj,
          status,
          max_versoes_restauraveis: maxVersoes,
          endereco,
          municipio,
          uf,
          cep,
          politica_qualidade_nome: politicaNome,
          politica_qualidade_codigo: politicaCodigo,
          cor_acento: cor,
          ...(prazoNcAutomaticaDias !== undefined && podeEditarPrazoNc ? { prazo_nc_automatica_dias: prazoNc } : {}),
          ...(prazoContestacaoDias !== undefined && podeEditarPrazoNc ? { prazo_resposta_contestacao_dias: prazoContestacao } : {}),
        });
        setState(result);
        if (result.ok) router.refresh();
      } finally {
        setPending(false);
      }
    })();
  }

  function onAssumir() {
    trocar(tenant.id, tenant.nome);
  }

  return (
    <div className="grid gap-5 md:grid-cols-2 items-start">
      <form onSubmit={onSubmit} className="rounded-card bg-paper p-5 elev-lattice space-y-4">
        <div className="flex items-center gap-2.5">
          <span className="font-display text-app-card text-forest-ink">
            {soEmpresa ? "Dados da empresa" : "Dados da concessão"}
          </span>
        </div>

        <label className="block">
          <span className="text-app-label font-medium text-lichen">Nome</span>
          <input
            value={nome}
            onChange={(e) => setNome(e.target.value)}
            className="mt-1 w-full px-3 py-2 rounded-input border border-data text-app-body"
          />
          {fieldError("nome") && (
            <p className="text-app-label text-status-block-text mt-1">
              {fieldError("nome")}
            </p>
          )}
        </label>

        {!soEmpresa && (
          <label className="block">
            <span className="text-app-label font-medium text-lichen">Slug</span>
            <input
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
              className="mt-1 w-full px-3 py-2 rounded-input border border-data font-mono text-app-cell"
            />
            {fieldError("slug") && (
              <p className="text-app-label text-status-block-text mt-1">
                {fieldError("slug")}
              </p>
            )}
          </label>
        )}

        <label className="block">
          <span className="text-app-label font-medium text-lichen">CNPJ</span>
          <input
            value={cnpj}
            onChange={(e) => setCnpj(e.target.value)}
            placeholder="somente números"
            className="mt-1 w-full px-3 py-2 rounded-input border border-data font-mono text-app-cell tnum"
          />
          {fieldError("cnpj") && <p className="text-app-label text-status-block-text mt-1">{fieldError("cnpj")}</p>}
        </label>

        {!soEmpresa && (
          <label className="block">
            <span className="text-app-label font-medium text-lichen">Status</span>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as TenantRow["status"])}
              className="mt-1 w-full px-3 py-2 rounded-input border border-data text-app-body"
            >
              <option value="ativo">Ativo</option>
              <option value="suspenso">Suspenso</option>
              <option value="cancelado">Cancelado</option>
            </select>
          </label>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="block sm:col-span-2">
            <span className="text-app-label font-medium text-lichen">Endereço</span>
            <input
              value={endereco}
              onChange={(e) => setEndereco(e.target.value)}
              placeholder="Rua, número"
              className="mt-1 w-full px-3 py-2 rounded-input border border-data text-app-body"
            />
          </label>
          <label className="block">
            <span className="text-app-label font-medium text-lichen">Município</span>
            <input
              value={municipio}
              onChange={(e) => setMunicipio(e.target.value)}
              className="mt-1 w-full px-3 py-2 rounded-input border border-data text-app-body"
            />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-app-label font-medium text-lichen">UF</span>
              <input
                value={uf}
                onChange={(e) => setUf(e.target.value.toUpperCase())}
                maxLength={2}
                className="mt-1 w-full px-3 py-2 rounded-input border border-data text-app-body uppercase"
              />
            </label>
            <label className="block">
              <span className="text-app-label font-medium text-lichen">CEP</span>
              <input
                value={cep}
                onChange={(e) => setCep(e.target.value)}
                placeholder="00000-000"
                className="mt-1 w-full px-3 py-2 rounded-input border border-data font-mono text-app-cell"
              />
            </label>
          </div>
        </div>

        <div>
          <label htmlFor="tenant-cor" className="block text-app-label font-medium text-lichen">Cor do cliente</label>
          <div className="mt-1 flex flex-wrap items-center gap-3">
            <input
              id="tenant-cor"
              type="color"
              value={cor}
              onChange={(e) => setCor(e.target.value)}
              aria-describedby="tenant-cor-ajuda"
              className="h-11 w-16 cursor-pointer rounded-input border border-input bg-paper p-1"
            />
            <span className="font-mono text-app-cell text-forest-ink">{cor.toUpperCase()}</span>
            <button type="button" onClick={() => setCor(COR_PADRAO)} className="btn btn-outline btn-sm">
              Usar as cores do sistema
            </button>
          </div>
          {coresLogo.length > 0 && (
            <div role="group" aria-label="Cores da logo" className="mt-2 flex flex-wrap items-center gap-2">
              <span className="text-app-label text-lichen">Cores da logo</span>
              {coresLogo.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={`Usar ${c}`}
                  aria-pressed={c === cor.toUpperCase()}
                  onClick={() => setCor(c)}
                  className="h-11 w-11 rounded-input border border-input ring-offset-2 aria-pressed:ring-2 aria-pressed:ring-forest-ink"
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
          )}
          <p id="tenant-cor-ajuda" className="mt-1 text-app-label text-lichen">
            Vem da logo padrão e pode ser trocada aqui. Pinta botões, links e o item ativo do menu. O sistema escurece ou clareia o tom para o texto se ler.
          </p>
          {avisoCor && <p role="status" className="mt-1 text-app-label text-status-warn-text">{avisoCor}</p>}
          {fieldError("cor_acento") && <p className="mt-1 text-app-label text-status-block-text">{fieldError("cor_acento")}</p>}
        </div>

        <fieldset className="space-y-3">
          <legend className="text-app-label font-medium text-lichen">
            Política de qualidade
          </legend>
          <label className="block">
            <span className="text-app-label text-lichen">Nome do documento</span>
            <input
              value={politicaNome}
              onChange={(e) => setPoliticaNome(e.target.value)}
              maxLength={200}
              placeholder="Política de Controle Tecnológico de Obras"
              className="mt-1 w-full px-3 py-2 rounded-input border border-data text-app-body"
            />
            {fieldError("politica_qualidade_nome") && (
              <p className="text-app-label text-status-block-text mt-1">
                {fieldError("politica_qualidade_nome")}
              </p>
            )}
          </label>
          <label className="block">
            <span className="text-app-label text-lichen">Código do documento</span>
            <input
              value={politicaCodigo}
              onChange={(e) => setPoliticaCodigo(e.target.value)}
              maxLength={60}
              placeholder="IN-ENG-01-R07"
              className="mt-1 w-full px-3 py-2 rounded-input border border-data font-mono text-app-cell"
            />
            {fieldError("politica_qualidade_codigo") && (
              <p className="text-app-label text-status-block-text mt-1">
                {fieldError("politica_qualidade_codigo")}
              </p>
            )}
          </label>
        </fieldset>

        {prazoNcAutomaticaDias !== undefined && (
          <div>
            <label className="block">
              <span className="text-app-label font-medium text-lichen">Prazo da NC automática (dias corridos)</span>
              <input
                type="number"
                min={1}
                max={90}
                value={prazoNc}
                disabled={!podeEditarPrazoNc}
                onChange={(e) => setPrazoNc(Number(e.target.value))}
                className="mt-1 w-full px-3 py-2 rounded-input border border-data text-app-body tnum"
              />
            </label>
            <p className="mt-1 text-app-label text-lichen">
              {podeEditarPrazoNc
                ? "Vale para a NC aberta por ficha reprovada. Não há norma por trás do número; o prazo segue correndo enquanto um pedido de cancelamento espera."
                : "Só o administrador do cliente muda este prazo."}
            </p>
            {fieldError("prazo_nc_automatica_dias") && (
              <p className="text-app-label text-status-block-text mt-1">{fieldError("prazo_nc_automatica_dias")}</p>
            )}
          </div>
        )}

        {prazoContestacaoDias !== undefined && (
          <div>
            <label className="block">
              <span className="text-app-label font-medium text-lichen">Prazo para responder contestação de NC (dias corridos)</span>
              <input
                type="number"
                min={1}
                max={90}
                value={prazoContestacao}
                disabled={!podeEditarPrazoNc}
                onChange={(e) => setPrazoContestacao(Number(e.target.value))}
                className="mt-1 w-full px-3 py-2 rounded-input border border-data text-app-body tnum"
              />
            </label>
            <p className="mt-1 text-app-label text-lichen">
              {podeEditarPrazoNc
                ? "Vale para os pedidos feitos depois da mudança. Não há norma por trás do número."
                : "Só o administrador do cliente muda este prazo."}
            </p>
            {fieldError("prazo_resposta_contestacao_dias") && (
              <p className="text-app-label text-status-block-text mt-1">{fieldError("prazo_resposta_contestacao_dias")}</p>
            )}
          </div>
        )}

        {!soEmpresa && (
          <label className="block">
            <span className="text-app-label font-medium text-lichen">
              Versões restauráveis por registro
            </span>
            <input
              type="number"
              min={1}
              max={20}
              value={maxVersoes}
              onChange={(e) => setMaxVersoes(Number(e.target.value))}
              className="mt-1 w-full px-3 py-2 rounded-input border border-data text-app-body tnum"
            />
            {fieldError("max_versoes_restauraveis") && (
              <p className="text-app-label text-status-block-text mt-1">
                {fieldError("max_versoes_restauraveis")}
              </p>
            )}
          </label>
        )}

        {state && !state.ok && (
          <p className="text-app-label text-status-block-text">{state.error}</p>
        )}

        <div className="flex items-center gap-3">
          <button type="submit" disabled={pending} className="btn btn-fill btn-sm inline-flex items-center gap-2 whitespace-nowrap">
            <SalvarIcon width={20} height={20} />
            {pending ? "Salvando…" : "Salvar"}
          </button>
          {state?.ok && (
            <span className="text-app-label text-status-ok-text">Salvo.</span>
          )}
        </div>

        {!isOwnTenant && !soEmpresa && (
          <div className="pt-3 border-t border-data">
            <button
              type="button"
              onClick={onAssumir}
              disabled={assumindo}
              className="btn btn-outline btn-sm"
            >
              {assumindo ? "Assumindo…" : "Assumir este tenant"}
            </button>
            <p className="mt-1.5 text-app-label text-mist">
              A UI passa a mostrar os dados de {tenant.nome} até você voltar
              pelo banner de impersonação.
            </p>
          </div>
        )}
      </form>

      {alvo && (
        <MotivoAssuncaoDialog
          clienteNome={alvo.nome}
          pending={assumindo}
          erro={erroAssumir}
          onConfirmar={confirmarMotivo}
          onCancelar={cancelarMotivo}
        />
      )}

      <div className="space-y-5">
        <LogoUploadPanel tenantId={tenant.id} titulo="Logo padrão" logoUrl={tenant.logo_url} onCor={setCor} />
        <LogoUploadPanel tenantId={tenant.id} versao="branca" titulo="Logo branca, para fundo escuro" logoUrl={tenant.logo_branca_url} />
      </div>
    </div>
  );
}
