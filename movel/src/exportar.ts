/** Gera o arquivo com os registros que faltam enviar e deixa a pessoa escolher onde salvar. Nada sai do aplicativo. */
import { montarArquivo } from "./arquivo";
import type { Registro } from "./fila";
import { marcaDaEstampa } from "./foto";
import { ENDERECO } from "./instalacao";
import NativeFoto from "./nativo/NativeFoto";
import { horaDoServidor, type Estado } from "./sessao";

/** Quantas fotos ficaram de fora, ou `null` se a pessoa desistiu de salvar. */
export async function exportar(registros: Registro[], estado: Estado): Promise<number | null> {
  const { nome, texto, dados, fotos } = montarArquivo(registros, horaDoServidor(estado));
  for (const { id, estampar } of fotos) {
    if (!estampar) continue;
    const concessao = estado.pacote?.concessoes.find((c) => c.id === estampar.projetoId);
    const marca = concessao ? marcaDaEstampa(concessao, estado.pacote!.cliente.logoUrl, ENDERECO) : { nome: "PaviTrack.Studio", logo: null };
    // Foto que não pôde ser lida fica de fora, contada no fim: as outras não se perdem por causa dela.
    await NativeFoto.estampar(id, estampar.linhas, marca.nome, marca.logo, estampar.ponto).catch(() => undefined);
  }
  const entraram = await NativeFoto.exportar(nome, texto, dados, fotos.map(({ id, nome }) => ({ id, nome })));
  return entraram < 0 ? null : fotos.length - entraram;
}
