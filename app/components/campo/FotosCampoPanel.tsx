"use client";

import { useRef, useState } from "react";
import { uuid } from "@/lib/offline/queue";
import { useRouter } from "next/navigation";
import { Dropzone } from "@/components/ui/Dropzone";
import { useOfflineQueue } from "@/lib/offline/useOfflineQueue";
import { usePodeEscrever } from "@/lib/hooks/usePodeEscrever";
import { avisarSeSessaoExpirada } from "@/lib/session-timeout";

/**
 * FotosCampoPanel (T-66, generalizado no T-110) — upload de fotos de campo
 * vinculadas a uma entidade (aplicação, pilha de RAP, ...) via `anexo`
 * (tabela polimórfica, `entidade_tipo`/`entidade_id`) + bucket `campo-fotos`
 * (mig 0025).
 *
 * Componente compartilhado — 2ª ocorrência idêntica do padrão do T-66
 * (aplicação) puxou a extração (SEC-2 §1: extrai na 2ª ocorrência, não na
 * 5ª similar). `entidadeId`/`fieldName` deixam o componente agnóstico de
 * qual entidade está anexando: cada módulo chamador injeta sua própria
 * server action (`lib/<dominio>/queries.ts` + `<dominio>/actions.ts`).
 *
 * Só-online v1 (decisão da fatia original): binário não entra na fila
 * IndexedDB do T-60 — com `online === false` o upload fica desabilitado com
 * aviso explícito (o operador tira as fotos com a câmera nativa e anexa ao
 * recuperar sinal).
 */

export type AnexoUploadState =
  | { ok: true; anexoId: string }
  | { ok: false; error?: string }
  | null;

export interface FotosCampoPanelProps {
  /** Id da entidade dona das fotos (aplicação, pilha, ...). */
  entidadeId: string;
  /** Nome do campo do FormData que carrega `entidadeId` (ex.: "aplicacao_id", "pilha_id"). */
  fieldName: string;
  fotos: { id: string; url: string; nome_arquivo: string | null }[];
  action: (
    prev: AnexoUploadState,
    formData: FormData
  ) => Promise<AnexoUploadState>;
  /**
   * Quem pode anexar a ESTA entidade (ex.: `podeAnexarFotoAplicacao`). Sem a prop vale o contexto `podeEscrever`
   * (pilha de RAP e demais, como sempre).
   */
  podeAnexar?: boolean;
  /** Frase mostrada a quem não pode anexar (só com `podeAnexar` definido). */
  semPermissao?: string;
}

export function FotosCampoPanel({
  entidadeId,
  fieldName,
  fotos,
  action,
  podeAnexar,
  semPermissao,
}: FotosCampoPanelProps) {
  const router = useRouter();
  const podeEscreverContexto = usePodeEscrever();
  const podeEscrever = podeAnexar ?? podeEscreverContexto;
  const { online } = useOfflineQueue();
  const [pending, setPending] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);

  // 0199 (DECISÃO-231): identificador de envio por arquivo escolhido (não pelo conteúdo: duas fotos iguais escolhidas de
  // propósito são dois envios). Reenviar o MESMO arquivo depois de falha reaproveita o identificador.
  const enviosRef = useRef(new WeakMap<File, string>());
  // Trava contra toque duplo no mesmo ciclo (`pending` só vale no desenho seguinte).
  const enviandoRef = useRef(false);

  async function enviar(files: File[]) {
    if (files.length === 0 || enviandoRef.current) return;
    enviandoRef.current = true;
    setPending(true);
    setErro(null);
    setOkMsg(null);
    try {
      let falhou = false;
      for (const file of files) {
        const fd = new FormData();
        fd.set(fieldName, entidadeId);
        fd.set("foto", file);
        let envio = enviosRef.current.get(file);
        if (!envio) {
          envio = uuid();
          enviosRef.current.set(file, envio);
        }
        fd.set("envio_id", envio);
        const result = await action(null, fd);
        if (!result?.ok) {
          setErro(result && !result.ok && result.error ? result.error : "Falha no upload.");
          falhou = true;
          break;
        }
        enviosRef.current.delete(file);
      }
      if (!falhou) {
        setOkMsg("Foto(s) anexada(s).");
        router.refresh();
      }
    } catch (err) {
      if (!avisarSeSessaoExpirada(err)) setErro("Falha de rede no upload.");
    } finally {
      enviandoRef.current = false;
      setPending(false);
    }
  }

  return (
    <section
      className="rounded-lg border border-subtle bg-paper p-4 elev-lattice flex flex-col gap-3"
      aria-label="Fotos de campo"
      data-testid="fotos-campo-panel"
    >
      <h2 className="font-sans font-bold text-forest-ink text-[15px]">
        Fotos de campo
      </h2>

      {podeEscrever && !online && (
        <p
          data-testid="fotos-offline-aviso"
          className="text-app-body text-status-warn-text p-2 bg-status-warn-bg rounded border border-status-warn-dot"
        >
          ⚠️ Sem conexão — o upload de fotos é só-online. Registre a aplicação
          (fila offline) e anexe as fotos quando recuperar o sinal.
        </p>
      )}

      {podeAnexar === false && semPermissao && (
        <p data-testid="fotos-sem-permissao" className="text-app-body text-lichen">
          {semPermissao}
        </p>
      )}

      {podeEscrever && (
        <Dropzone
          accept="image/*"
          multiple
          onFiles={(files) => void enviar(files)}
          hint="JPG/PNG até 8 MB — tire as fotos com a câmera e anexe aqui."
        />
      )}
      <p className="sr-only" aria-live="polite">
        {pending ? "Enviando foto…" : ""}
      </p>
      {erro && (
        <p
          role="alert"
          data-testid="fotos-erro"
          className="text-app-label text-status-block-text"
        >
          {erro}
        </p>
      )}
      {okMsg && !erro && (
        <p data-testid="fotos-ok" role="status" className="text-app-label text-status-ok-text">
          {okMsg}
        </p>
      )}

      {fotos.length > 0 && (
        <div
          className="grid grid-cols-3 sm:grid-cols-4 gap-2"
          data-testid="fotos-grid"
        >
          {fotos.map((f) => (
            <a
              key={f.id}
              href={f.url}
              target="_blank"
              rel="noreferrer"
              title={f.nome_arquivo ?? "Foto de campo"}
              className="block rounded overflow-hidden border border-subtle"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={f.url}
                alt={f.nome_arquivo ?? "Foto de campo"}
                className="w-full h-24 object-cover"
                loading="lazy"
              />
            </a>
          ))}
        </div>
      )}
    </section>
  );
}
