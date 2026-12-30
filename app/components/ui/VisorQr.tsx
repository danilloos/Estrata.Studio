"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { NOME_PRODUTO } from "@/lib/brand";

/**
 * Visor de QR em tela cheia, com o leitor NATIVO do navegador (`BarcodeDetector`; sem dependência nova). Abre a câmera ao
 * montar e a desliga ao desmontar, inclusive a que só abre depois do cancelamento; a 1ª leitura vence. Quem usa só o
 * oferece quando `detectorDoNavegador()` existe. Portal no `document.body` (z-70, acima da faixa "Sem conexão").
 */

const INTERVALO_LEITURA_MS = 300;

type Detector = { detect: (fonte: CanvasImageSource) => Promise<{ rawValue: string }[]> };
type DetectorCtor = new (opts: { formats: string[] }) => Detector;

export function detectorDoNavegador(): DetectorCtor | null {
  if (typeof window === "undefined") return null;
  return (window as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector ?? null;
}

export function VisorQr({ titulo, instrucao, semCamera, onLido, onCancelar }: {
  titulo: string;
  instrucao: string;
  /** O que fazer sem a câmera, para completar "Libere a câmera do navegador para o …, ou". */
  semCamera: string;
  onLido: (texto: string) => void;
  onCancelar: () => void;
}) {
  const [falha, setFalha] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const lidoRef = useRef(onLido);
  useEffect(() => {
    lidoRef.current = onLido;
  });

  useEffect(() => {
    let vivo = true;
    let timer: number | undefined;
    let stream: MediaStream | null = null;
    const parar = () => {
      vivo = false;
      window.clearInterval(timer);
      stream?.getTracks().forEach((t) => t.stop());
      stream = null;
    };
    const abrir = async () => {
      const Ctor = detectorDoNavegador();
      if (!Ctor) return setFalha(true);
      try {
        const aberto = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" } } });
        if (!vivo) return aberto.getTracks().forEach((t) => t.stop());
        stream = aberto;
        if (videoRef.current) {
          videoRef.current.srcObject = aberto;
          await videoRef.current.play().catch(() => undefined);
        }
        if (!vivo) return;
        const detector = new Ctor({ formats: ["qr_code"] });
        timer = window.setInterval(async () => {
          const video = videoRef.current;
          if (!video || video.readyState < 2) return;
          const achados = await detector.detect(video).catch(() => []);
          if (achados.length === 0 || !vivo) return;
          parar();
          lidoRef.current(achados[0].rawValue);
        }, INTERVALO_LEITURA_MS);
      } catch {
        if (vivo) setFalha(true);
      }
    };
    void abrir();
    return parar;
  }, []);

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={titulo}
      className="fixed inset-0 z-70 bg-black flex flex-col"
      onKeyDown={(e) => {
        if (e.key === "Escape") onCancelar();
      }}
    >
      <video ref={videoRef} playsInline muted autoPlay className="flex-1 min-h-0 w-full object-contain" />
      <div className="p-4 space-y-3 bg-black">
        <p className="text-app-body text-white">{instrucao}</p>
        {falha && (
          <p role="alert" className="text-app-body text-status-warn-bg">
            Libere a câmera do navegador para o {NOME_PRODUTO}, ou {semCamera}.
          </p>
        )}
        <button type="button" autoFocus onClick={onCancelar} className="min-h-[56px] w-full rounded-md border border-white px-4 text-app-body font-semibold text-white">
          Cancelar
        </button>
      </div>
    </div>,
    document.body,
  );
}
