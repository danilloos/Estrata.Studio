// Worker (worker_threads) da leitura de nota fiscal: recebe o arquivo, devolve o resultado de `lerArquivoNfe` e termina.
// Nada sai daqui além da mensagem para a thread principal: sem banco, sem rede.
import { parentPort, workerData } from "node:worker_threads";
import { lerArquivoNfe } from "./leitura";

const { bytes, nome } = workerData as { bytes: Uint8Array; nome: string };

lerArquivoNfe(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength), nome).then(
  (resultado) => parentPort!.postMessage(resultado),
  // Erro não previsto: a frase é a mesma de queda do worker.
  () => parentPort!.postMessage({ ok: false, erro: "Não foi possível ler o arquivo agora. Tente de novo; se continuar, avise o suporte." })
);
