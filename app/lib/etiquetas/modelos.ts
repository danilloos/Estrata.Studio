/** As cinco etiquetas de 60 × 40 mm em uso. O catálogo da tela e a folha A4 saem daqui; o desenho, dos componentes de impressão. */
export const MODELOS_ETIQUETA = [
  {
    id: "testemunho",
    nome: "Testemunho de pista",
    colar: "Na peça extraída da pista, logo depois da extração.",
    imprime: "Operador, gestor ou administrador, no escritório, antes do campo. Km, sentido, faixa e data se escrevem à mão.",
    tela: { nome: "Sondagens, Códigos e etiquetas", href: "/sondagens/testemunho/etiquetas" },
    qr: "Traz o código da peça. O laboratório lê no recebimento.",
  },
  {
    id: "concreto",
    nome: "Concreto moldado",
    colar: "Em cada cilindro da moldagem. Sai uma etiqueta por cilindro.",
    imprime: "Quem cadastra a moldagem, na página dela.",
    tela: { nome: "Fichas de ensaio, categoria Concreto", href: "/fichas?categoria=concreto" },
    qr: "Abre a moldagem no cilindro.",
  },
  {
    id: "amostra",
    nome: "Amostra",
    colar: "Na embalagem da amostra de mistura, ligante, solo ou agregado que vai ao laboratório.",
    imprime: "Quem registra a amostra, ao salvar ou na página dela.",
    tela: { nome: "Amostras", href: "/amostras" },
    qr: "Traz o código da amostra. O laboratório lê na chegada.",
  },
  {
    id: "equipamento",
    nome: "Equipamento",
    colar: "No corpo do equipamento, à vista de quem usa. Troque a cada calibração.",
    imprime: "Gestor ou administrador, na página do equipamento.",
    tela: { nome: "Equipamentos", href: "/equipamentos" },
    qr: "Abre o equipamento e mostra se a calibração está em dia.",
  },
  {
    id: "jazida",
    nome: "Amostra de jazida",
    colar: "No saco da amostra colhida em jazida ou pedreira.",
    imprime: "Quem registra a amostra, na página da jazida.",
    tela: { nome: "Jazidas e pedreiras", href: "/jazidas" },
    qr: "Abre a jazida de onde a amostra saiu.",
  },
] as const;

export type ModeloEtiqueta = (typeof MODELOS_ETIQUETA)[number];

export function modeloEtiqueta(id: unknown): ModeloEtiqueta | null {
  return MODELOS_ETIQUETA.find((m) => m.id === id) ?? null;
}
