/** Cores do sistema (`DESIGN.md`) e a hora escrita em português. O Hermes do Android não garante `Intl` em pt-BR. */
export const COR = {
  fundo: "#e9eceb",
  papel: "#ffffff",
  texto: "#262b2f",
  apoio: "#535b61",
  linha: "#c3c9cb",
  bordaCampo: "#7f888d",
  acao: "#0b4f86",
  acaoPressionada: "#083a63",
  escolhido: "#e0eaf3",
  erro: "#8e2a24",
} as const;

const dois = (n: number) => String(n).padStart(2, "0");

/** "30/12 às 14h05", na hora do aparelho. */
export function dataHora(iso: string): string {
  const d = new Date(iso);
  return `${dois(d.getDate())}/${dois(d.getMonth() + 1)} às ${dois(d.getHours())}h${dois(d.getMinutes())}`;
}
