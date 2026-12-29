"use client";

import { useEffect, useState } from "react";
import { VisorQr, detectorDoNavegador } from "@/components/ui/VisorQr";
import { CLASSE_ESPERA, esperaProps, useHidratado } from "@/lib/hooks/useHidratado";
import { codigoDaLeitura } from "@/lib/domain/carga/descarga";

/**
 * Leitura do código da carga (T-250 fatia 6, DECISÃO-90): QR do ticket pela câmera com o leitor NATIVO do
 * navegador (`BarcodeDetector`; sem dependência nova) ou o código digitado XXXX-XXXX. A conferência Luhn
 * vem antes de qualquer consulta (`codigoDaLeitura`). Navegador sem leitor: só a digitação. A câmera é o
 * `VisorQr`; sem `<form>` aqui dentro.
 */

const BOTAO = "min-h-[56px] px-4 rounded-md font-semibold text-app-body";
const MSG_CONFERE = "Código não confere: confira os 8 sinais (XXXX-XXXX) no ticket.";

export function LerCodigoCarga({ onCodigo, desabilitado = false }: { onCodigo: (codigo: string) => void; desabilitado?: boolean }) {
  const pronto = useHidratado();
  const [texto, setTexto] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [temLeitor, setTemLeitor] = useState(false);
  const [aberta, setAberta] = useState(false);

  useEffect(() => setTemLeitor(!!detectorDoNavegador()), []);

  function conferir(lido: string) {
    const c = codigoDaLeitura(lido);
    if (!c.ok) {
      setErro(MSG_CONFERE);
      return;
    }
    setErro(null);
    setTexto(c.codigo);
    onCodigo(c.codigo);
  }

  return (
    <section className="space-y-2" aria-label="Carga">
      <label htmlFor="descarga-codigo" className="block text-app-label font-semibold text-forest-ink">Código da carga</label>
      <div className="flex gap-2">
        <input
          id="descarga-codigo"
          inputMode="text"
          autoCapitalize="characters"
          autoComplete="off"
          placeholder="XXXX-XXXX"
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          className="flex-1 min-w-0 min-h-[56px] px-3 rounded-md border border-subtle bg-paper font-mono text-xl uppercase tracking-wider"
        />
        <button type="button" disabled={desabilitado} onClick={() => conferir(texto)} {...esperaProps(pronto)} className={`${BOTAO} bg-accent-700 text-paper disabled:opacity-50 ${CLASSE_ESPERA}`}>
          Conferir carga
        </button>
      </div>
      {temLeitor ? (
        <button type="button" onClick={() => setAberta(true)} className={`${BOTAO} w-full border border-dashed border-subtle text-forest-ink`}>
          Ler QR do ticket
        </button>
      ) : (
        <p className="text-app-label text-lichen">Este navegador não lê QR: digite o código do ticket.</p>
      )}
      {erro && <p role="alert" className="text-app-body text-status-block-text">{erro}</p>}

      {aberta && (
        <VisorQr
          titulo="Ler QR do ticket"
          instrucao="Aponte para o QR do ticket da carga."
          semCamera="digite o código"
          onCancelar={() => setAberta(false)}
          onLido={(texto) => {
            setAberta(false);
            conferir(texto);
          }}
        />
      )}
    </section>
  );
}
