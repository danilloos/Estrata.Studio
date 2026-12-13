"use client";

import { useEffect, useRef, useState } from "react";
import { NOME_PRODUTO } from "@/lib/brand";

/**
 * QrScanner (T-66, movido p/ ui na task QR-equipamento 2026-08-24) — leitura de
 * **BarcodeDetector API nativa** (Chrome/Edge 88+, Android — o alvo do
 * piloto de campo em PWA). Sem lib externa (decisão da fatia: a API cobre
 * o caso de uso e evita +1 dependência).
 *
 * Navegadores sem suporte (iOS Safari hoje) caem no input manual do
 * CampoConsulta — sempre visível como fallback universal.
 *
 * QR com a câmera (BarcodeDetector). Uso: `<QrScanner onTicket={(t) => ...} />`
 * — dispara a cada leitura (ticket de lote OU identificador de equipamento;
 * o caller decide se ignora repetidos.
 *
 * `rotulo` nomeia o que está sendo lido nos textos de fallback/aria — o
 * componente serve dois fluxos (ticket de lote e código de equipamento).
 */

interface DetectedBarcode {
  rawValue: string;
}
interface BarcodeDetectorLike {
  detect(source: CanvasImageSource): Promise<DetectedBarcode[]>;
}
declare global {
  interface Window {
    BarcodeDetector?: new (opts?: {
      formats?: string[];
    }) => BarcodeDetectorLike;
  }
}

export function QrScanner({
  onTicket,
  rotulo = "ticket",
}: {
  onTicket: (ticket: string) => void;
  rotulo?: string;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [suportado, setSuportado] = useState<boolean | null>(null);
  const [escaneando, setEscaneando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const pararRef = useRef(false);
  const ultimoRef = useRef<string>("");

  useEffect(() => {
    setSuportado(typeof window !== "undefined" && "BarcodeDetector" in window);
  }, []);

  useEffect(() => {
    // cleanup ao desmontar
    return () => {
      pararRef.current = true;
      const v = videoRef.current;
      const stream = v?.srcObject as MediaStream | null;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  async function iniciar() {
    setErro(null);
    pararRef.current = false;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
        audio: false,
      });
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setEscaneando(true);

      const detector = new window.BarcodeDetector!({
        formats: ["qr_code"],
      });
      // loop de detecção — para no unmount/parar
      while (!pararRef.current && videoRef.current) {
        try {
          const codes = await detector.detect(videoRef.current);
          const valor = codes[0]?.rawValue?.trim();
          if (valor && valor !== ultimoRef.current) {
            ultimoRef.current = valor;
            onTicket(valor);
          }
        } catch {
          // frame ainda não pronto — segue o loop
        }
        await new Promise((r) => setTimeout(r, 300));
      }
    } catch (e) {
      setErro(
        e instanceof Error && /denied|not allowed/i.test(e.message)
          ? "Permissão de câmera negada — use a digitação manual."
          : "Não foi possível acessar a câmera — use a digitação manual."
      );
      setEscaneando(false);
    }
  }

  function parar() {
    pararRef.current = true;
    const stream = videoRef.current?.srcObject as MediaStream | null;
    stream?.getTracks().forEach((t) => t.stop());
    setEscaneando(false);
  }

  if (suportado === null) {
    return <p className="text-app-label text-lichen">Verificando câmera…</p>;
  }

  if (!suportado) {
    return (
      <p
        data-testid="qr-nao-suportado"
        className="text-app-body text-lichen p-3 bg-status-warn-bg rounded-lg border border-status-warn-dot"
      >
        Este navegador não tem leitor de QR nativo (BarcodeDetector). Use a
        digitação manual do {rotulo} abaixo — ou abra o {NOME_PRODUTO} no Chrome
        (Android/ desktop) para escanear.
      </p>
    );
  }

  return (
    <div data-testid="qr-scanner" className="space-y-3">
      <div className="relative rounded-lg overflow-hidden bg-parchment border border-subtle aspect-square max-w-[320px] mx-auto">
        <video
          ref={videoRef}
          playsInline
          muted
          className="w-full h-full object-cover"
          aria-label={`Câmera para leitura do QR do ${rotulo}`}
        />
        {!escaneando && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/40">
            <span className="text-parchment text-app-body font-semibold px-4 text-center">
              Câmera parada
            </span>
          </div>
        )}
      </div>
      {erro && (
        <p role="alert" className="text-app-label text-status-block-text">
          {erro}
        </p>
      )}
      <div className="flex justify-center">
        {escaneando ? (
          <button
            type="button"
            onClick={parar}
            data-testid="qr-btn-parar"
            className="px-4 py-2 rounded-[7px] border border-subtle text-[14px] font-bold text-forest-ink hover:bg-parchment transition-colors"
          >
            Parar câmera
          </button>
        ) : (
          <button
            type="button"
            onClick={iniciar}
            data-testid="qr-btn-iniciar"
            className="px-5 py-3 rounded-[7px] bg-forest-ink text-parchment text-[15px] font-bold hover:bg-forest-ink-hover transition-colors"
          >
            📷 Escanear QR do ticket
          </button>
        )}
      </div>
    </div>
  );
}
