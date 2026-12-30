// Web Worker do "Medir arquivo": recebe o arquivo escolhido, lê em fluxo e devolve progresso e o resultado.
// Nada sai daqui além de mensagens para a página: sem rede, sem gravação. Cancelar = a página encerra o worker (`terminate`).
import { medirArquivo, pedacosDoStream, type ResultadoMedida } from "./medir";

export type PedidoMedida = { tipo: "medir"; arquivo: File; tetoArquivo: number; restanteCliente: number };
export type RespostaMedida = { tipo: "progresso"; lidos: number; total: number } | { tipo: "fim"; resultado: ResultadoMedida };

const contexto = self as unknown as {
  onmessage: ((e: MessageEvent<PedidoMedida>) => void) | null;
  postMessage(m: RespostaMedida): void;
};

contexto.onmessage = async (e) => {
  let resultado: ResultadoMedida;
  try {
    const { arquivo, tetoArquivo, restanteCliente } = e.data;
    let ultimo = 0;
    resultado = await medirArquivo({
      nome: arquivo.name,
      bytes: arquivo.size,
      fluxo: pedacosDoStream(arquivo.stream()),
      tetoArquivo,
      restanteCliente,
      aoProgredir: (lidos) => {
        const agora = Date.now();
        if (agora - ultimo < 100 && lidos < arquivo.size) return;
        ultimo = agora;
        contexto.postMessage({ tipo: "progresso", lidos, total: arquivo.size });
      },
    });
  } catch {
    resultado = { ok: false, motivo: "ilegivel", mensagem: "Não foi possível ler o arquivo. Tente de novo." };
  }
  contexto.postMessage({ tipo: "fim", resultado });
};
