/**
 * Subtítulo da obra na escolha de `/obras` (T-208/T-211, SPECS §Obra-Nome §13):
 * rodovia e o que o título não disser — tipo, km e sentido só aparecem quando
 * faltam no título (nome manual, obra sem TH na malha) — mais a obra principal
 * do TH. Funções puras.
 */
import { temLocalizacao, type ObraEscolha } from "./escolha";

const SEP = " · ";

/**
 * Km como no título montado pelo SQL (`obra_km_texto`, migration 0110): vírgula,
 * 2 casas, a 3ª só quando não é zero, sem separador de milhar.
 */
export const kmTexto = (n: number) =>
  n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 3, useGrouping: false });

const intervaloKm = (f: { km_inicial: number; km_final: number }) =>
  f.km_inicial === f.km_final ? kmTexto(f.km_inicial) : `${kmTexto(f.km_inicial)}–${kmTexto(f.km_final)}`;

/**
 * "<rodovia> km <ini>[–<fim>]" — a mesma redação no subtítulo de /obras e no menu
 * da topbar. Quando `titulo` já traz esse km como bloco inteiro, devolve só a rodovia.
 */
export function faixaKmTexto(
  f: { rodovia: string; km_inicial: number; km_final: number },
  titulo?: string,
): string {
  const km = `km ${intervaloKm(f)}`;
  return titulo?.split(SEP).includes(km) ? f.rodovia : `${f.rodovia} ${km}`;
}

export function subtituloObra(
  o: Pick<ObraEscolha, "nome" | "tipo_rotulo" | "faixas" | "ponto" | "th_principal">,
): string {
  // Comparação por bloco inteiro do título: "km 26,15" não casa com "km 26,155".
  const noTitulo = o.nome.split(SEP);
  const blocos: string[] = [];
  if (o.tipo_rotulo && !noTitulo.includes(o.tipo_rotulo)) blocos.push(o.tipo_rotulo);

  const f = o.faixas[0];
  if (f) {
    const mais = o.faixas.length > 1 ? ` (+${o.faixas.length - 1})` : "";
    blocos.push(`${faixaKmTexto(f, o.nome)}${mais}`);
    const sentido = f.sentido?.trim();
    if (sentido && noTitulo.at(-1) !== sentido) blocos.push(`sentido ${sentido}`);
    if (!temLocalizacao(o)) blocos.push("sem localização");
  } else {
    blocos.push(o.ponto ? "localização por ponto" : "sem localização");
  }
  if (o.th_principal && o.th_principal !== o.tipo_rotulo && !noTitulo.includes(o.th_principal)) {
    blocos.push(`principal do TH: ${o.th_principal}`);
  }
  return blocos.join(SEP);
}
