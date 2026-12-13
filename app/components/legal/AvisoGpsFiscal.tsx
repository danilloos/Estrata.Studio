"use client";

import Link from "next/link";
import { useCallback, useRef, useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { AVISO_GPS_CHAVE, ROTA_POLITICA_DO_MEU_CLIENTE } from "@/lib/lgpd/termos";

/** localStorage pode falhar (aba privada, bloqueio): sem ele o aviso aparece de novo, sem quebrar nada. */
function jaViuAviso(): boolean {
  try {
    return window.localStorage.getItem(AVISO_GPS_CHAVE) === "1";
  } catch {
    return false;
  }
}

function marcarAviso(): void {
  try {
    window.localStorage.setItem(AVISO_GPS_CHAVE, "1");
  } catch {
    // sem armazenamento: vale só nesta tela
  }
}

/**
 * Aviso ao fiscal antes da 1ª leitura de GPS no aparelho (T-259, DECISÃO-87 D7; modelo em
 * `.lgpd/modelo-aviso-motorista.md` §3). Uma vez por aparelho. Não é pedido de consentimento (base: legítimo
 * interesse do cliente), por isso o botão é "Entendi". Fechar a janela também conta como visto.
 *
 * Uso: `const { avisoGps, antesDoGps } = useAvisoGps();` renderize `{avisoGps}` e faça
 * `await antesDoGps()` antes de `lerLocalizacao()`.
 */
/** Textos que mudam entre a saída (fiscal da usina) e a descarga (apontador na pista). Passe T259v, D3. */
const TEXTO_AVISO = {
  saida: {
    titulo: "Localização e fotos na saída de carga",
    prova: "A localização, a hora, seu nome e as fotos servem de prova da carga para a empresa cliente.",
    fotos: "Fotografe o caminhão e a placa. Evite pegar pessoas na foto.",
    longe: "Se o registro ficar longe da usina ou sem localização, abre uma não conformidade. Uma pessoa sempre analisa. Você pode pedir revisão.",
  },
  descarga: {
    titulo: "Localização e fotos na descarga",
    prova: "A localização, a hora, seu nome e as fotos servem de prova da carga para a empresa cliente.",
    fotos: "Fotografe o termômetro e a descarga. Evite pegar pessoas na foto.",
    longe: "Se o registro ficar longe do km informado, abre uma não conformidade. Uma pessoa sempre analisa. Você pode pedir revisão.",
  },
  // T-268 (DECISÃO-101): telas sem regra de "longe" — o texto diz só o que o código faz.
  campo: {
    titulo: "Localização e fotos na aplicação em campo",
    prova: "A localização, a hora, seu nome e as fotos servem de registro da aplicação para a empresa cliente.",
    fotos: "Fotografe a pista e o serviço aplicado. Evite pegar pessoas na foto.",
    longe: "A localização só preenche a latitude e a longitude do trecho. Confira com o trecho e corrija antes de salvar, se precisar.",
  },
  jazida: {
    titulo: "Localização e fotos na jazida",
    prova: "A localização, a hora, seu nome e as fotos servem de registro do ponto da jazida para a empresa cliente.",
    fotos: "Fotografe a jazida e o ponto de coleta. Evite pegar pessoas na foto.",
    longe: "A localização registra o ponto da jazida. Confira os números antes de salvar e corrija, se precisar.",
  },
} as const;

export type ContextoAvisoGps = keyof typeof TEXTO_AVISO;

export function useAvisoGps(contexto: ContextoAvisoGps = "saida") {
  const texto = TEXTO_AVISO[contexto];
  const [aberto, setAberto] = useState(false);
  const esperando = useRef<(() => void)[]>([]);

  const antesDoGps = useCallback(
    () =>
      new Promise<void>((resolve) => {
        if (jaViuAviso()) return resolve();
        esperando.current.push(resolve);
        setAberto(true);
      }),
    []
  );

  function fechar() {
    marcarAviso();
    setAberto(false);
    const fila = esperando.current;
    esperando.current = [];
    fila.forEach((r) => r());
  }

  const avisoGps = (
    <Modal
      open={aberto}
      onOpenChange={(o) => {
        if (!o) fechar();
      }}
      titulo={texto.titulo}
      maxW="lg"
    >
      <div className="space-y-3 text-app-body text-forest-ink" data-aviso-gps>
        <ul className="list-disc pl-5 space-y-1">
          <li>Ao registrar, o app lê a localização do seu celular <strong>uma vez</strong>. Não acompanha você o tempo todo.</li>
          <li>{texto.prova}</li>
          <li>{texto.fotos}</li>
          <li>{texto.longe}</li>
          <li>
            Saiba mais na{" "}
            <Link href={ROTA_POLITICA_DO_MEU_CLIENTE} target="_blank" rel="noopener noreferrer" className="underline">
              Política de Privacidade da sua empresa
            </Link>
            .
          </li>
        </ul>
        <button type="button" onClick={fechar} className="w-full min-h-[56px] rounded-md font-semibold bg-forest-ink text-paper">
          Entendi
        </button>
      </div>
    </Modal>
  );

  return { avisoGps, antesDoGps };
}
