"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { dimensoesReduzidas, QUALIDADE_JPEG, reduzirFoto } from "@/lib/caminhao/reduzirFoto";
import { NOME_PRODUTO } from "@/lib/brand";
import { TentarDeNovoIcon } from "@/components/icons/acao";

/**
 * Foto do caminhão na saída (T-250 fatia 4b, DECISÃO-81): CÂMERA AO VIVO dentro do app
 * (`getUserMedia`, câmera traseira, captura em canvas) — sem galeria. A estampa é aplicada
 * na hora de gravar (`estamparFoto`), com os dados finais da saída; aqui sai a ORIGINAL.
 * Navegador sem `getUserMedia`: cai na câmera do sistema (`<input capture>`; Ruling 4b).
 * O visor abre por portal no `document.body` (o `transform` da página prende o `fixed`).
 * Sem `<form>` aqui dentro: o componente vive dentro do formulário da saída.
 */
export interface FotoCapturada {
  file: File;
  capturadaEm: Date;
}

const MSG_CAMERA = `Libere a câmera do navegador para o ${NOME_PRODUTO} e toque em Tentar de novo.`;
const BOTAO = "min-h-[56px] px-4 rounded-md font-semibold text-app-body";

function temGetUserMedia(): boolean {
  return typeof navigator !== "undefined" && typeof navigator.mediaDevices?.getUserMedia === "function";
}

function capturarQuadro(video: HTMLVideoElement): Promise<Blob | null> {
  const novas = dimensoesReduzidas(video.videoWidth, video.videoHeight);
  const w = novas?.w ?? video.videoWidth;
  const h = novas?.h ?? video.videoHeight;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx || w === 0 || h === 0) return Promise.resolve(null);
  ctx.drawImage(video, 0, 0, w, h);
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", QUALIDADE_JPEG));
}

/** Textos da câmera; o padrão é o da foto do caminhão na saída. A descarga (T-250 6) usa os seus. */
export interface TextosCamera {
  rotulo: string;
  rotuloDeNovo: string;
  titulo: string;
  instrucao: string;
  idSistema: string;
}

const TEXTOS_CAMINHAO: TextosCamera = {
  rotulo: "Foto do caminhão *",
  rotuloDeNovo: "Tirar de novo a foto do caminhão",
  titulo: "Foto do caminhão",
  instrucao: "Enquadre o caminhão com a placa visível.",
  idSistema: "saida-foto-caminhao",
};

export function CameraCaminhao({ foto, onCapturada, erro, textos = TEXTOS_CAMINHAO }: {
  foto: FotoCapturada | null;
  onCapturada: (f: FotoCapturada) => void;
  erro?: string;
  textos?: TextosCamera;
}) {
  const [montado, setMontado] = useState(false);
  const [suporte, setSuporte] = useState(true);
  const [aberta, setAberta] = useState(false);
  const [falha, setFalha] = useState<string | null>(null);
  const [previa, setPrevia] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  // 4b-c: cada pedido de câmera tem número; Cancelar/fechar/desmontar invalida os pedidos em voo,
  // e a câmera que chegar depois é desligada na hora.
  const pedidoRef = useRef(0);

  useEffect(() => {
    setMontado(true);
    setSuporte(temGetUserMedia());
    return () => {
      pedidoRef.current += 1;
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  useEffect(() => {
    if (!foto) return setPrevia(null);
    const url = URL.createObjectURL(foto.file);
    setPrevia(url);
    return () => URL.revokeObjectURL(url);
  }, [foto]);

  function parar() {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }

  async function ligar() {
    setFalha(null);
    parar();
    const pedido = ++pedidoRef.current;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } },
      });
      if (pedido !== pedidoRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }
    } catch {
      if (pedido === pedidoRef.current) setFalha(MSG_CAMERA);
    }
  }

  function abrir() {
    setAberta(true);
    void ligar();
  }

  function fechar() {
    pedidoRef.current += 1;
    parar();
    setAberta(false);
  }

  async function capturar() {
    const video = videoRef.current;
    const blob = video ? await capturarQuadro(video) : null;
    if (!blob) return setFalha("A câmera ainda não mostrou a imagem. Aguarde e capture de novo.");
    onCapturada({ file: new File([blob], "caminhao-original.jpg", { type: "image/jpeg" }), capturadaEm: new Date() });
    fechar();
  }

  async function doSistema(file: File | undefined) {
    if (!file) return;
    onCapturada({ file: await reduzirFoto(file), capturadaEm: new Date() });
  }

  const rotulo = foto ? textos.rotuloDeNovo : textos.rotulo;

  return (
    <div className="space-y-2" data-testid="camera-caminhao">
      {previa && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={previa} alt={`${textos.titulo} (prévia, sem a estampa)`} className="w-full max-h-64 object-contain rounded-md bg-forest-ink/5" />
      )}
      {suporte ? (
        <button type="button" onClick={abrir}
          className={`${BOTAO} w-full border border-dashed border-subtle text-forest-ink`}>
          {rotulo}
        </button>
      ) : (
        <>
          <label htmlFor={textos.idSistema}
            className={`${BOTAO} flex items-center justify-center border border-dashed border-subtle text-forest-ink cursor-pointer`}>
            {rotulo}
          </label>
          <input id={textos.idSistema} data-testid="camera-caminhao-sistema" type="file" accept="image/*" capture="environment"
            className="sr-only" onChange={(e) => void doSistema(e.target.files?.[0])} />
        </>
      )}
      {erro && <p className="text-app-label text-status-block-text">{erro}</p>}

      {montado && aberta && createPortal(
        <div role="dialog" aria-modal="true" aria-label={textos.titulo}
          className="fixed inset-0 z-70 bg-black flex flex-col">
          <video ref={videoRef} playsInline muted autoPlay className="flex-1 w-full object-contain" />
          <div className="p-4 space-y-3 bg-black">
            <p className="text-app-body text-white">{textos.instrucao}</p>
            {falha && <p role="alert" className="text-app-body text-status-warn-bg">{falha}</p>}
            <div className="flex gap-3">
              {falha ? (
                <button type="button" onClick={() => void ligar()} className={`${BOTAO} flex-1 bg-white text-forest-ink inline-flex items-center justify-center gap-2`}>
                  <TentarDeNovoIcon width={20} height={20} />
                  Tentar de novo
                </button>
              ) : (
                <button type="button" onClick={() => void capturar()} className={`${BOTAO} flex-1 bg-white text-forest-ink`}>
                  Capturar
                </button>
              )}
              <button type="button" onClick={fechar} className={`${BOTAO} border border-white text-white`}>
                Cancelar
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
