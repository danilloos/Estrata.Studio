/**
 * Divide a lista de blocos em lotes de envio (desenho B.1 passo 5): no máximo `blocosMax` blocos e `bytesMax` bytes
 * (decodificados) por lote, na ordem dada. O lote é o intervalo `[de, ate)` da lista. Mesma entrada, mesmos lotes:
 * a retomada depende disso (o banco guarda só quantos lotes já entraram).
 */
export function partirEmLotes(tamanhos: readonly number[], limites: { blocosMax: number; bytesMax: number }): { de: number; ate: number }[] {
  const lotes: { de: number; ate: number }[] = [];
  let de = 0;
  let bytes = 0;
  tamanhos.forEach((t, i) => {
    if (t > limites.bytesMax) throw new RangeError(`Bloco de ${t} bytes passa do limite de ${limites.bytesMax} bytes do lote.`);
    if (i > de && (i - de >= limites.blocosMax || bytes + t > limites.bytesMax)) {
      lotes.push({ de, ate: i });
      de = i;
      bytes = 0;
    }
    bytes += t;
  });
  if (tamanhos.length > de) lotes.push({ de, ate: tamanhos.length });
  return lotes;
}
