"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CLASSE_ESPERA, esperaProps, useHidratado } from "@/lib/hooks/useHidratado";
import { codigoDaLeitura } from "@/lib/domain/carga/descarga";
import { NOME_PRODUTO } from "@/lib/brand";

/**
 * Leitura do código da carga (T-250 fatia 6, DECISÃO-90): QR do ticket pela câmera com o leitor NATIVO do
 * navegador (`BarcodeDetector`; sem dependência nova) ou o código digitado XXXX-XXXX. A conferência Luhn
 * vem antes de qualquer consulta (`codigoDaLeitura`). Navegador sem leitor: só a digitação. O visor abre
 * por portal no `document.body` (z-[70], acima da faixa "Sem conexão"); sem `<form>` aqui dentro.
 */

const BOTAO = "min-h-[56px] px-4 rounded-md font-semibold text-app-body";
const INTERVALO_LEITURA_MS = 300;
const MSG_CONFERE = "Código não confere: confira os 8 sinais (XXXX-XXXX) no ticket.";

type Detector = { detect: (fonte: CanvasImageSource) => Promise<{ rawValue: string }[]> };
type DetectorCtor = new (opts: { formats: string[] }) => Detector;

function detectorDoNavegador(): DetectorCtor | null {
  if (typeof window === "undefined") return null;
  return ((window as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector ?? null);
}

export function LerCodigoCarga({ onCodigo, desabilitado = false }: { onCodigo: (codigo: string) => void; desabilitado?: boolean }) {
  const pronto = useHidratado();
  const [texto, setTexto] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [temLeitor, setTemLeitor] = useState(false);
  const [aberta, setAberta] = useState(false);
  const [falhaCamera, setFalhaCamera] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  // 6c: cada abertura tem número; cancelar/fechar/desmontar invalida a abertura em voo (a câmera que chegar
  // depois é desligada) e a 1ª leitura da abertura vence (detecções em voo não leem 2x).
  const aberturaRef = useRef(0);

  useEffect(() => {
    setTemLeitor(!!detectorDoNavegador());
    return () => {
      aberturaRef.current += 1;
      parar();
    };
  }, []);

  function parar() {
    if (timerRef.current !== null) window.clearInterval(timerRef.current);
    timerRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }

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

  async function abrirCamera() {
    const Ctor = detectorDoNavegador();
    if (!Ctor) return;
    setFalhaCamera(null);
    setAberta(true);
    const abertura = ++aberturaRef.current;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" } } });
      if (abertura !== aberturaRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }
      const detector = new Ctor({ formats: ["qr_code"] });
      timerRef.current = window.setInterval(async () => {
        const video = videoRef.current;
        if (!video || video.readyState < 2) return;
        const achados = await detector.detect(video).catch(() => []);
        if (achados.length === 0 || abertura !== aberturaRef.current) return;
        fechar();
        conferir(achados[0].rawValue);
      }, INTERVALO_LEITURA_MS);
    } catch {
      if (abertura === aberturaRef.current) setFalhaCamera(`Libere a câmera do navegador para o ${NOME_PRODUTO}, ou digite o código.`);
    }
  }

  function fechar() {
    aberturaRef.current += 1;
    parar();
    setAberta(false);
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
        <button type="button" disabled={desabilitado} onClick={() => conferir(texto)} {...esperaProps(pronto)} className={`${BOTAO} bg-forest-ink text-paper disabled:opacity-50 ${CLASSE_ESPERA}`}>
          Conferir carga
        </button>
      </div>
      {temLeitor ? (
        <button type="button" onClick={() => void abrirCamera()} className={`${BOTAO} w-full border border-dashed border-subtle text-forest-ink`}>
          Ler QR do ticket
        </button>
      ) : (
        <p className="text-app-label text-lichen">Este navegador não lê QR: digite o código do ticket.</p>
      )}
      {erro && <p role="alert" className="text-app-body text-status-block-text">{erro}</p>}

      {aberta && createPortal(
        <div role="dialog" aria-modal="true" aria-label="Ler QR do ticket" className="fixed inset-0 z-70 bg-black flex flex-col">
          <video ref={videoRef} playsInline muted autoPlay className="flex-1 w-full object-contain" />
          <div className="p-4 space-y-3 bg-black">
            <p className="text-app-body text-white">Aponte para o QR do ticket da carga.</p>
            {falhaCamera && <p role="alert" className="text-app-body text-status-warn-bg">{falhaCamera}</p>}
            <button type="button" onClick={fechar} className={`${BOTAO} w-full border border-white text-white`}>Cancelar</button>
          </div>
        </div>,
        document.body
      )}
    </section>
  );
}
