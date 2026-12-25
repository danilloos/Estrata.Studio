"use client";

/**
 * Teste da impressora térmica antes de ligar a impressão nas saídas (T-250 fatia 8, SPECS §Lote-Usina L9/L40).
 * Imprime um ticket de exemplo (TESTE-0001) para conferir: conexão BLE, layout em 58 mm e leitura do QR.
 */
import { useEffect, useMemo, useState } from "react";
import { ImprimirIcon } from "@/components/icons/acao";
import { montarTicketEscpos, type TicketImpressao } from "@/lib/domain/carga/ticket_escpos";
import { urlTicketCarga } from "@/lib/domain/carga/ticket";
import { ehAndroid, imprimirBluetooth, suportaBluetooth, urlRawBt } from "@/lib/impressao/bluetooth";

const EXEMPLO: Omit<TicketImpressao, "url"> = {
  codigo: "TESTE-0001",
  dataHora: new Date().toISOString(),
  placa: "ABC1D23",
  pesoT: 12.5,
  temperaturaC: 158,
  ticketBalanca: "TK-TESTE",
  lote: "LOTE-TESTE",
  usina: "Usina de teste",
  traco: "TRACO-TESTE",
  cliente: "Cliente de teste",
  obra: "Obra de teste",
  rodovia: "BR-116",
  km: 370.25,
  sentido: "Norte",
  faixa: "Faixa 1",
};

type Suporte = { bluetooth: boolean; android: boolean } | null;

export function ImpressoraTeste({ base }: { base: string }) {
  const [suporte, setSuporte] = useState<Suporte>(null);
  const [enviando, setEnviando] = useState(false);
  const [status, setStatus] = useState("");
  const [erro, setErro] = useState("");

  // Detecção só no navegador: no servidor não há `navigator`.
  useEffect(() => {
    setSuporte({ bluetooth: suportaBluetooth(), android: ehAndroid() });
  }, []);

  const bytes = useMemo(
    () => montarTicketEscpos({ ...EXEMPLO, url: urlTicketCarga(base, EXEMPLO.codigo, EXEMPLO.rodovia, EXEMPLO.km) }),
    [base]
  );

  async function imprimir() {
    setEnviando(true);
    setErro("");
    setStatus("Escolha a impressora na lista do Bluetooth…");
    try {
      const nome = await imprimirBluetooth(bytes);
      setStatus(`Ticket de teste enviado para ${nome}. Confira o papel e leia o QR com a câmera.`);
    } catch (e) {
      if (e instanceof Error && e.name === "NotFoundError") {
        setStatus("Nenhuma impressora escolhida.");
      } else {
        setStatus("");
        setErro(e instanceof Error ? e.message : "Não foi possível imprimir.");
      }
    } finally {
      setEnviando(false);
    }
  }

  if (!suporte) return null;

  return (
    <div className="space-y-5">
      <ol className="list-decimal pl-5 space-y-1 text-app-body text-lichen">
        <li>Ligue a impressora e ative o Bluetooth do celular.</li>
        <li>Toque em imprimir e escolha a impressora na lista.</li>
        <li>Confira o ticket: código no topo, placa acima do QR, km abaixo, 3 assinaturas.</li>
        <li>Leia o QR com a câmera do celular: deve abrir o link do ticket.</li>
      </ol>

      {suporte.bluetooth ? (
        <button type="button" className="btn btn-fill" onClick={imprimir} disabled={enviando}>
          {enviando ? "Imprimindo…" : "Imprimir teste por Bluetooth"}
        </button>
      ) : (
        <p className="text-app-body text-forest-ink">
          Neste aparelho não dá para imprimir pelo navegador (iPhone e alguns navegadores não têm Bluetooth).
          No dia a dia, mostre o QR do ticket na tela. Para testar a impressora, use um Android com o Chrome.
        </p>
      )}

      {suporte.android && (
        <div className="space-y-2">
          <p className="text-app-body text-lichen">
            A impressora não aparece na lista ou não imprime? Use o RawBT, app gratuito da Play Store
            para impressora só com Bluetooth clássico.
          </p>
          <a className="btn btn-outline inline-flex items-center gap-2" href={urlRawBt(bytes)}>
            <ImprimirIcon width={20} height={20} />
            Imprimir pelo RawBT
          </a>
        </div>
      )}

      <p role="status" aria-live="polite" className="text-app-body text-forest-ink">
        {status}
      </p>
      {erro && (
        <p role="alert" className="text-app-body text-status-block-text">
          {erro}
        </p>
      )}
    </div>
  );
}
