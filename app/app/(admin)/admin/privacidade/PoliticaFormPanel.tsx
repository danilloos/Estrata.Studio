"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { FormPanel } from "@/components/ui/FormPanel";
import { salvarPoliticaAction } from "@/lib/lgpd/politica_actions";
import type { AdminActionState } from "@/lib/admin/_shared";
import { SalvarIcon } from "@/components/icons/acao";
import { POLITICA_TEXTO_MAX, type PoliticaTipo, type PoliticaVersao } from "@/lib/lgpd/politica";

const CAMPO = "mt-1 w-full px-3 py-2 rounded-input border border-data text-app-body";

/**
 * Nova versão da política de privacidade do cliente (T-269, DECISÃO-102): link OU texto, e-mail do canal e
 * Encarregado. Painel flutuante sobre o histórico. Salvar sobe a versão e todos os usuários aceitam de novo.
 */
export function PoliticaFormPanel({ vigente }: { vigente: PoliticaVersao | null }) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [tipo, setTipo] = useState<PoliticaTipo>(vigente?.tipo ?? "link");
  const [url, setUrl] = useState(vigente?.url ?? "");
  const [texto, setTexto] = useState(vigente?.texto ?? "");
  const [canal, setCanal] = useState(vigente?.canal_email ?? "");
  const [encarregado, setEncarregado] = useState(vigente?.encarregado_nome ?? "");
  const [state, setState] = useState<AdminActionState | null>(null);
  const [pending, setPending] = useState(false);

  const fieldError = (f: string) => (state && !state.ok ? state.fieldErrors?.[f] : undefined);
  const erroCampo = (f: string) =>
    fieldError(f) && <p className="text-app-label text-status-block-text mt-1">{fieldError(f)}</p>;

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    void (async () => {
      try {
        const base = { canal_email: canal, encarregado_nome: encarregado };
        const r = await salvarPoliticaAction(tipo === "link" ? { tipo, url, ...base } : { tipo, texto, ...base });
        setState(r);
        if (r.ok) {
          setAberto(false);
          router.refresh();
        }
      } finally {
        setPending(false);
      }
    })();
  }

  return (
    <FormPanel
      title="Nova versão da política de privacidade"
      subtitle="Ao salvar, a versão sobe e todos os usuários do cliente aceitam de novo."
      ctaLabel="+ Nova versão"
      open={aberto}
      onOpenChange={setAberto}
    >
      <form onSubmit={onSubmit} className="space-y-4">
        <fieldset className="flex gap-4 text-app-body">
          <legend className="text-app-label font-medium text-lichen">Como publicar</legend>
          <label className="flex items-center gap-2">
            <input type="radio" name="tipo" checked={tipo === "link"} onChange={() => setTipo("link")} />
            Link para a política
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" name="tipo" checked={tipo === "texto"} onChange={() => setTipo("texto")} />
            Texto aqui
          </label>
        </fieldset>

        {tipo === "link" ? (
          <label className="block">
            <span className="text-app-label font-medium text-lichen">Endereço (https://)</span>
            <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" className={`${CAMPO} font-mono`} />
            {erroCampo("url")}
          </label>
        ) : (
          <label className="block">
            <span className="text-app-label font-medium text-lichen">Texto da política</span>
            <textarea
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              rows={10}
              maxLength={POLITICA_TEXTO_MAX}
              className={CAMPO}
            />
            {erroCampo("texto")}
          </label>
        )}

        <label className="block">
          <span className="text-app-label font-medium text-lichen">E-mail do canal de privacidade</span>
          <input type="email" value={canal} onChange={(e) => setCanal(e.target.value)} className={CAMPO} />
          {erroCampo("canal_email")}
        </label>

        <label className="block">
          <span className="text-app-label font-medium text-lichen">Nome do Encarregado</span>
          <input value={encarregado} onChange={(e) => setEncarregado(e.target.value)} className={CAMPO} />
          {erroCampo("encarregado_nome")}
        </label>

        {state && !state.ok && state.error && (
          <p role="alert" className="text-app-label text-status-block-text">{state.error}</p>
        )}

        <div className="flex items-center gap-3">
          <button type="submit" disabled={pending} className="btn btn-fill btn-sm inline-flex items-center gap-2 whitespace-nowrap">
            <SalvarIcon width={20} height={20} />
            {pending ? "Salvando…" : "Salvar nova versão"}
          </button>
          <button type="button" onClick={() => setAberto(false)} className="btn btn-outline btn-sm">
            Cancelar
          </button>
        </div>
      </form>
    </FormPanel>
  );
}
