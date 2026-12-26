"use client";

import { useRef, useState, useTransition } from "react";
import { ExcluirIcon } from "@/components/icons/acao";
import { useRouter } from "next/navigation";
import { ConfirmDialog } from "@/components/ui/Dialog";
import { inputCls } from "@/components/ui/inputCls";
import { usePodeEscrever } from "@/lib/hooks/usePodeEscrever";
import { formatBytes, formatDate } from "@/lib/domain/format";
import { ANEXO_MAX_BYTES, ANEXO_MAX_ROTULO, TIPOS_ANEXO, type SondagemAnexoRow, type TipoAnexo, type TipoAnexoBanco } from "@/lib/sondagem/schema";
import { anexarSondagemAction, excluirAnexoSondagemAction } from "@/app/(operacao)/sondagens/anexo_actions";

/** Anexos do furo — SPECS §Sondagens §3.8. Tipo do arquivo é checado pelo conteúdo no servidor. */

export const TIPO_ANEXO_ROTULO: Record<TipoAnexoBanco, string> = {
  boletim_pdf: "Boletim (PDF)",
  foto: "Foto",
  planilha: "Planilha",
  croqui: "Croqui",
  outro: "Outro",
  foto_pista_testemunho: "Foto da pista",
  foto_tapamento: "Foto do fechamento do furo",
};

const ACEITOS = ".pdf,.png,.jpg,.jpeg,.webp,.xlsx,application/pdf,image/png,image/jpeg,image/webp";

export interface AnexosPanelProps {
  sondagemId: string;
  anexos: SondagemAnexoRow[];
  podeExcluir: boolean;
}

export function AnexosPanel({ sondagemId, anexos, podeExcluir: podeExcluirProp }: AnexosPanelProps) {
  const podeEscrever = usePodeEscrever();
  const podeExcluir = podeEscrever && podeExcluirProp;
  const router = useRouter();
  const arquivoRef = useRef<HTMLInputElement>(null);
  const [tipo, setTipo] = useState<"" | TipoAnexo>("");
  const [erro, setErro] = useState<string | null>(null);
  const [avisos, setAvisos] = useState<string[]>([]);
  const [excluindo, setExcluindo] = useState<SondagemAnexoRow | null>(null);
  const [pendente, iniciar] = useTransition();
  const temBoletim = anexos.some((a) => a.tipo === "boletim_pdf");

  function anexar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErro(null);
    setAvisos([]);
    const file = arquivoRef.current?.files?.[0];
    if (!file) return setErro("Escolha um arquivo.");
    if (file.size > ANEXO_MAX_BYTES) return setErro(`Arquivo acima de ${ANEXO_MAX_ROTULO}.`);
    const fd = new FormData();
    fd.set("arquivo", file);
    fd.set("tipo", tipo);
    iniciar(async () => {
      const r = await anexarSondagemAction(sondagemId, fd);
      if (!r.ok) return setErro(r.error ?? "Falha ao anexar.");
      if (arquivoRef.current) arquivoRef.current.value = "";
      setTipo("");
      router.refresh();
    });
  }

  async function excluir(justificativa: string) {
    if (!excluindo) return;
    setErro(null);
    const r = await excluirAnexoSondagemAction(excluindo.id, justificativa);
    if (!r.ok) return setErro(r.error ?? "Falha ao excluir o anexo.");
    setAvisos(r.avisos ?? []);
    router.refresh();
  }

  return (
    <section aria-labelledby="anexos-titulo" className="space-y-3">
      <h2 id="anexos-titulo" className="font-display text-app-h2 text-forest-ink">
        Anexos
      </h2>

      {anexos.length === 0 ? (
        <p className="text-app-body text-lichen">
          Nenhum anexo. A conferência da sondagem exige o PDF do boletim; fotos, planilha bruta e croqui entram aqui também.
        </p>
      ) : (
        <ul className="divide-y divide-[rgba(0,31,31,.12)] border-y border-data">
          {anexos.map((a) => (
            <li key={a.id} className="flex items-center gap-3 py-2 min-h-[44px]">
              <div className="min-w-0 flex-1">
                {a.url ? (
                  <a
                    href={a.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block truncate text-app-body text-forest-ink underline underline-offset-2 hover:text-forest-hover"
                  >
                    {a.nome_arquivo}
                  </a>
                ) : (
                  <span className="block truncate text-app-body text-forest-ink" title="Link indisponível no momento">
                    {a.nome_arquivo}
                  </span>
                )}
                <span className="text-app-label text-lichen">
                  {TIPO_ANEXO_ROTULO[a.tipo] ?? a.tipo} · <span className="font-mono tnum">{formatBytes(a.tamanho_bytes)}</span> ·{" "}
                  <span className="font-mono tnum">{formatDate(a.criado_em)}</span>
                </span>
              </div>
              {podeExcluir && (
                <button
                  type="button"
                  onClick={() => setExcluindo(a)}
                  className="btn btn-outline btn-sm min-h-[44px] shrink-0 inline-flex items-center gap-2 whitespace-nowrap"
                  aria-label={`Excluir anexo ${a.nome_arquivo}`}
                >
                  <ExcluirIcon width={20} height={20} />
                  Excluir
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {avisos.map((m) => (
        <p key={m} role="status" className="rounded-input bg-status-warn-bg px-3 py-2 text-app-body text-forest-ink">
          {m}
        </p>
      ))}

      {podeEscrever && (
      <form onSubmit={anexar} className="space-y-2" aria-label="Anexar arquivo">
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex-1 min-w-[200px]">
            <span className="block text-app-label font-medium text-lichen">Arquivo</span>
            <input ref={arquivoRef} type="file" name="arquivo" accept={ACEITOS} className={`${inputCls(false)} min-h-[44px] py-2`} />
          </label>
          <label>
            <span className="block text-app-label font-medium text-lichen">Tipo</span>
            <select
              value={tipo}
              onChange={(e) => setTipo(e.target.value as "" | TipoAnexo)}
              className={`${inputCls(false)} min-h-[44px]`}
            >
              <option value="">Pelo arquivo</option>
              {TIPOS_ANEXO.map((t) => (
                <option key={t} value={t}>
                  {TIPO_ANEXO_ROTULO[t]}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" disabled={pendente} aria-busy={pendente} className="btn btn-fill btn-sm min-h-[44px] disabled:opacity-50">
            {pendente ? "Enviando…" : "Anexar"}
          </button>
        </div>
        <p className="text-app-label text-lichen">
          PDF, PNG, JPEG, WEBP ou XLSX, até {ANEXO_MAX_ROTULO}. {temBoletim ? "" : "PDF entra como boletim."}
        </p>
        {erro && (
          <p role="alert" className="text-app-body text-status-block-text">
            {erro}
          </p>
        )}
      </form>
      )}

      <ConfirmDialog
        open={excluindo !== null}
        onOpenChange={(aberto) => !aberto && setExcluindo(null)}
        titulo="Excluir anexo?"
        descricao={
          excluindo?.tipo === "boletim_pdf"
            ? `${excluindo.nome_arquivo} será apagado. Se for o último PDF do boletim, a sondagem volta a rascunho.`
            : `${excluindo?.nome_arquivo ?? ""} será apagado do acervo.`
        }
        justificativaLabel="Motivo da exclusão"
        confirmarLabel="Excluir anexo"
        onConfirmar={excluir}
      />
    </section>
  );
}
