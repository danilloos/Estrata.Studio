/** Uma obra de arte como a tela da lista a recebe (`obra_arte`, migration 0213). Km no km da concessão; extensão em metros. */
export interface ObraDeArteLinha {
  id: string;
  rodovia: string;
  uf: string;
  tipo: string;
  nome: string | null;
  kmInicial: number;
  kmFinal: number;
  /** Extensão do inventário. Vazia só na passarela sem dado. */
  extensaoM: number | null;
}
