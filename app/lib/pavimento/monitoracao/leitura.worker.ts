// Worker (worker_threads) da importação de pavimento: recebe o arquivo, devolve o resultado de `lerArquivo` e termina.
// Nada sai daqui além da mensagem para a thread principal: sem banco, sem rede.
import { parentPort, workerData } from "node:worker_threads";
import { lerArquivo } from "./leitura";

const { bytes, nome } = workerData as { bytes: Uint8Array; nome: string };

lerArquivo(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength), nome).then(
  (resultado) => parentPort!.postMessage(resultado),
  (erro) => {
    // Erro não previsto: a principal o registra; a frase da tela é a mesma de arquivo que não abre.
    parentPort!.postMessage({ ok: false, error: "Não foi possível abrir a planilha: o arquivo está corrompido ou protegido.", aviso: { mensagem: "[pavimento.importar] erro no worker", motivo: String(erro) } });
  }
);
