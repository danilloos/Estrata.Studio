"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ExcluirIcon, NovoIcon } from "@/components/icons/acao";
import { FieldGroup } from "@/components/ui/FieldGroup";
import { inputClsPaper } from "@/components/ui/inputCls";
import type { ResponsavelLaboratorio } from "@/lib/laboratorio/schema";
import { desmarcarResponsavelAction, marcarResponsavelAction } from "../actions";

export interface ResponsaveisPanelProps {
  laboratorioId: string;
  /** `null` = a leitura falhou. Quem ainda pode ser marcado só vem para o administrador. */
  pessoas: readonly ResponsavelLaboratorio[] | null;
  podeMarcar: boolean;
}

/** Laboratoristas responsáveis: só eles assinam o laudo das fichas (0259, DECISÃO-520 e 522). */
export function ResponsaveisPanel({ laboratorioId, pessoas, podeMarcar }: ResponsaveisPanelProps) {
  const router = useRouter();
  const [pendente, setPendente] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  if (!pessoas) {
    return (
      <p role="alert" className="text-app-body text-status-block-text">
        Não foi possível ler os responsáveis deste laboratório. Atualize a página.
      </p>
    );
  }
  const marcados = pessoas.filter((p) => p.marcado);
  const candidatos = pessoas.filter((p) => !p.marcado);

  async function executar(acao: () => Promise<{ ok: true } | { ok: false; error: string }>): Promise<boolean> {
    setErro(null);
    setPendente(true);
    try {
      const r = await acao();
      if (r.ok) router.refresh();
      else setErro(r.error);
      return r.ok;
    } catch {
      setErro("Não foi possível salvar. Confira a conexão e tente de novo.");
      return false;
    } finally {
      setPendente(false);
    }
  }

  function marcar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const dados = new FormData(form);
    void executar(() => marcarResponsavelAction(laboratorioId, String(dados.get("usuario") ?? ""), String(dados.get("funcao") ?? ""))).then(
      (ok) => ok && form.reset()
    );
  }

  return (
    <div className="space-y-4">
      <p className="text-app-body text-lichen max-w-[75ch]">
        Só quem está marcado aqui assina o laudo das fichas de ensaio. Sem a assinatura, a ficha não é validada e o PDF não sai.
      </p>
      {!marcados.some((p) => p.vale) && (
        <p className="rounded-card border border-status-warn-dot/40 bg-status-warn-bg p-3 text-app-body text-status-warn-text" data-testid="responsavel-falta">
          Falta marcar o laboratorista responsável deste laboratório.
          {!podeMarcar && " Quem marca é o administrador do sistema na concessionária."}
        </p>
      )}
      {marcados.length > 0 && (
        <ul className="divide-y divide-subtle">
          {marcados.map((p) => (
            <li key={p.user_id} className="flex flex-wrap items-center justify-between gap-3 py-2">
              <div className="min-w-0">
                <p className="text-app-body text-forest-ink break-words">
                  {p.nome}, {p.funcao}
                </p>
                {!p.vale && (
                  <p className="text-app-body text-status-block-text">Não pode assinar: perdeu o papel ou a ligação com este laboratório.</p>
                )}
              </div>
              {podeMarcar && (
                <button
                  type="button"
                  className="btn inline-flex min-h-11 items-center gap-2 disabled:opacity-50"
                  disabled={pendente}
                  aria-label={`Desmarcar ${p.nome}`}
                  onClick={() => void executar(() => desmarcarResponsavelAction(laboratorioId, p.user_id))}
                  data-testid={`responsavel-desmarcar-${p.user_id}`}
                >
                  <ExcluirIcon width={20} height={20} />
                  Desmarcar
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {podeMarcar &&
        (candidatos.length === 0 ? (
          <p className="text-app-body text-lichen max-w-[75ch]" data-testid="responsavel-sem-candidato">
            Não há outra pessoa para marcar. Pode ser marcado quem tem o papel Laboratório e está ligado a este laboratório, ou o operador de
            uma obra habilitada acima. Os papéis ficam em Administração, Usuários.
          </p>
        ) : (
          <form onSubmit={marcar} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end" data-testid="responsavel-form">
            <FieldGroup label="Pessoa" htmlFor="responsavel-usuario" size="md">
              <select id="responsavel-usuario" name="usuario" required defaultValue="" className={`${inputClsPaper(false)} min-h-11`}>
                <option value="">Escolha a pessoa</option>
                {candidatos.map((p) => (
                  <option key={p.user_id} value={p.user_id}>
                    {p.nome}
                  </option>
                ))}
              </select>
            </FieldGroup>
            <FieldGroup label="Função no laudo" htmlFor="responsavel-funcao" size="md">
              <input
                id="responsavel-funcao"
                name="funcao"
                required
                minLength={2}
                maxLength={80}
                defaultValue="Laboratorista responsável"
                className={`${inputClsPaper(false)} min-h-11`}
              />
            </FieldGroup>
            <button type="submit" disabled={pendente} className="btn btn-fill inline-flex min-h-11 items-center gap-2 disabled:opacity-50">
              <NovoIcon width={20} height={20} />
              {pendente ? "Salvando…" : "Marcar responsável"}
            </button>
          </form>
        ))}
      {erro && (
        <p role="alert" className="text-app-body text-status-block-text" data-testid="responsavel-erro">
          {erro}
        </p>
      )}
    </div>
  );
}
