/**
 * Bloco do pavimento em isometria (eixos a 30°, redução √(2/3) nos três), com um testemunho saindo do furo.
 * Ilustração sem escala, só com as cores do sistema (`globals.css`); a pista não tem espessura nem medida.
 */

/** Ladrilhos de pedra que se repetem sem emenda (células de Voronoi, geradas uma vez). */
const BRITA =
  "M-6 35L-15 35L-29 15L-11 -8L9 2ZM1 91L-30 61L-15 44L-6 44L0 47L9 83ZM75 -10L87 -41L96 -41L119 -4L108 3ZM140 -5L152 -39L153 -40L185 -36L169 5L153 7ZM188 12L172 6L188 -35L195 -37L199 -37L206 -10ZM3 40L-3 37L12 4L34 -3L37 38ZM13 82L4 46L37 44L41 46L33 78ZM31 125L2 109L7 95L14 87L34 83L41 90L36 120ZM11 158L-9 148L-16 122L-1 114L28 131L33 151L32 152ZM42 37L40 -3L40 -4L64 -3L73 34L63 41L46 40ZM45 85L37 79L45 48L62 49L73 74L68 87ZM39 121L45 90L68 91L75 109ZM40 149L36 129L40 124L76 113L82 117L70 148L65 151ZM68 -3L73 -6L107 7L97 30L76 33ZM78 72L67 47L77 39L98 36L111 55L108 67ZM87 112L81 107L73 89L79 77L109 71L114 82L99 109L96 111ZM75 150L87 119L96 119L119 156L108 163ZM116 52L103 32L113 10L123 3L134 2L148 14L146 27L137 45ZM145 89L120 79L115 69L118 57L138 51L158 72ZM103 112L118 84L143 94L147 115L146 115ZM123 154L99 117L102 115L146 119L133 153ZM183 57L153 28L154 14L170 13L186 19L199 39L184 56ZM161 70L141 48L151 30L181 59L174 66ZM185 117L154 114L150 93L163 76L176 72L193 115ZM140 155L152 121L153 120L185 124L169 165L153 167ZM214 35L205 35L191 15L209 -8L229 2ZM221 91L190 61L205 44L214 44L220 47L229 83ZM197 114L180 71L186 64L188 63L220 93L215 107L200 114ZM188 172L172 166L188 125L195 123L199 123L206 150ZM3 200L-3 197L12 164L34 157L37 198ZM42 197L40 157L40 156L64 157L73 194L63 201L46 200ZM68 157L73 154L107 167L97 190L76 193ZM214 195L205 195L191 175L209 152L229 162ZM223 40L217 37L232 4L254 -3L257 38ZM231 158L211 148L204 122L219 114L248 131L253 151L252 152Z";
const MIUDA =
  "M-3 72L-6 71L-11 65L-9 56L-8 56L0 59L0 68ZM55 -5L56 -7L65 -10L66 -10L72 -2L71 -2L57 1ZM108 2L101 -4L111 -10L115 -9L117 -2L115 1ZM5 16L5 8L7 5L15 5L17 7L17 14L14 20ZM0 34L0 24L2 22L12 26L13 30L10 35ZM3 53L-4 49L-1 41L-1 41L9 42L10 49ZM7 68L6 59L14 55L17 57L18 66ZM8 84L5 77L8 74L19 72L21 74L16 85ZM24 14L24 7L30 7L36 13L35 16ZM22 26L21 23L23 17L34 19L33 25L30 27ZM19 47L18 40L21 35L29 36L30 46L22 49ZM28 67L26 65L25 56L33 53L40 56L40 57L33 65L29 67ZM22 88L27 77L28 77L34 84L30 90L24 90ZM34 3L39 -3L46 -3L47 3L47 7L40 9ZM41 26L41 20L43 17L49 15L55 21L48 29ZM36 45L34 35L38 33L45 36L45 38L43 48ZM47 75L37 69L45 61L45 61ZM38 80L32 73L36 71L46 77L47 78L46 80ZM57 8L57 5L72 2L65 15L65 15L62 15ZM53 36L52 34L60 26L62 26L67 34L65 38ZM51 51L50 50L50 50L52 40L64 42L63 50L61 51ZM53 76L53 74L51 61L61 61L62 72ZM55 85L56 83L65 80L66 80L72 88L71 88L57 91ZM70 18L77 5L78 5L82 5L85 14ZM75 29L71 21L71 21L86 18L87 20L80 29ZM72 51L73 43L75 39L80 39L80 39L85 50L83 53ZM70 72L69 72L69 60L70 59L81 62L82 65ZM78 83L72 75L84 68L85 71L85 81L83 83ZM96 14L94 12L91 2L94 0L98 0L105 6L99 15ZM85 34L85 33L93 24L96 25L96 25L97 32L96 35ZM90 48L85 37L95 39L96 45ZM103 64L93 65L92 63L91 59L93 55L99 53L105 55ZM94 81L94 71L104 69L109 75L98 81ZM114 18L103 18L103 17L108 8L116 7L116 16ZM113 34L104 31L103 24L113 24L114 34ZM108 47L102 45L101 38L103 35L112 38L109 46ZM117 72L114 71L109 65L111 56L112 56L120 59L120 68ZM108 92L101 86L111 80L115 81L117 88L115 91ZM34 93L39 87L46 87L47 93L47 97L40 99ZM96 104L94 102L91 92L94 90L98 90L105 96L99 105ZM120 34L120 24L122 22L132 26L133 30L130 35ZM123 53L116 49L119 41L119 41L129 42L130 49Z";

/** Topo e fundo de cada camada, em unidades do bloco. */
const CAMADAS = [
  { nome: "Revestimento", topo: 0, fundo: 31, tinta: "corte-asfalto" },
  { nome: "Base", topo: 31, fundo: 90, tinta: "corte-base" },
  { nome: "Sub-base", topo: 90, fundo: 152, tinta: "corte-sub-base" },
  { nome: "Subleito", topo: 152, fundo: 235, tinta: "corte-subleito" },
] as const;
const ALTURA = 235;
const LADO = 380;
const K = Math.sqrt(2 / 3);
const DX = K * Math.cos(Math.PI / 6);
const DY = K / 2;
/** Centro da face de cima; o furo e o testemunho têm o eixo aqui. */
const CX = 350;
const CY = 330;
const RAIO = 74;
/** Círculo no plano da pista vira elipse com esta razão entre os eixos. */
const ELIPSE = 1 / Math.sqrt(3);
const TOPO_DO_TESTEMUNHO = CY - 34 - ALTURA * K;
const matriz = (...m: number[]) => `matrix(${m.map((n) => n.toFixed(4)).join(" ")})`;

function Face({ transform, sombra }: { transform: string; sombra: number }) {
  return (
    <g transform={transform}>
      {CAMADAS.map((c) => (
        <rect key={c.nome} y={c.topo} width={LADO} height={c.fundo - c.topo + 0.6} fill={`url(#${c.tinta})`} />
      ))}
      <rect width={LADO} height={ALTURA} className="fill-forest-ink" opacity={sombra} />
    </g>
  );
}

export function CorteDoPavimento() {
  const pe = TOPO_DO_TESTEMUNHO + ALTURA * K;
  return (
    <div aria-hidden data-corte-pavimento className="h-full w-full bg-parchment">
      <svg viewBox="50 30 750 670" className="sticky top-0 h-[100dvh] w-full">
        <defs>
        <pattern id="corte-asfalto" width="120" height="90" patternUnits="userSpaceOnUse">
          <rect width="120" height="90" className="fill-forest-ink" />
          <path d={MIUDA} className="fill-stone" opacity="0.45" />
        </pattern>
        <pattern id="corte-base" width="220" height="160" patternUnits="userSpaceOnUse">
          <rect width="220" height="160" className="fill-lichen" />
          <path d={BRITA} fill="rgb(var(--linha))" />
        </pattern>
        <pattern id="corte-sub-base" width="120" height="90" patternUnits="userSpaceOnUse">
          <rect width="120" height="90" fill="rgb(var(--linha))" />
          <path d={MIUDA} className="fill-mist" opacity="0.6" />
        </pattern>
        <pattern id="corte-subleito" width="14" height="14" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="14" height="14" className="fill-parchment" />
          <rect width="14" height="14" className="fill-saffron" opacity="0.3" />
          <rect width="2" height="14" className="fill-saffron" opacity="0.45" />
        </pattern>
        <linearGradient id="corte-volume">
          <stop offset="0" stopColor="rgb(var(--forest-ink))" stopOpacity="0.5" />
          <stop offset="0.35" stopColor="rgb(var(--forest-ink))" stopOpacity="0" />
          <stop offset="0.6" stopColor="rgb(var(--forest-ink))" stopOpacity="0" />
          <stop offset="1" stopColor="rgb(var(--forest-ink))" stopOpacity="0.6" />
        </linearGradient>
      </defs>

        <Face transform={matriz(DX, DY, 0, K, CX - LADO * DX, CY)} sombra={0} />
        <Face transform={matriz(DX, -DY, 0, K, CX, CY + LADO * DY)} sombra={0.2} />
        <rect width={LADO} height={LADO} className="fill-stone" transform={matriz(DX, DY, -DX, DY, CX, CY - LADO * DY)} />
        <ellipse cx={CX} cy={CY} rx={RAIO + 6} ry={(RAIO + 6) * ELIPSE} className="fill-forest-ink" />

        {/* Testemunho: de baixo para cima, para a curva de cada camada cobrir a de baixo */}
        {[...CAMADAS].reverse().map((c) => {
          const fundo = TOPO_DO_TESTEMUNHO + c.fundo * K;
          return (
            <path
              key={c.nome}
              d={`M${CX - RAIO} ${TOPO_DO_TESTEMUNHO}V${fundo}A${RAIO} ${RAIO * ELIPSE} 0 0 0 ${CX + RAIO} ${fundo}V${TOPO_DO_TESTEMUNHO}Z`}
              fill={`url(#${c.tinta})`}
            />
          );
        })}
        <path
          d={`M${CX - RAIO} ${TOPO_DO_TESTEMUNHO}V${pe}A${RAIO} ${RAIO * ELIPSE} 0 0 0 ${CX + RAIO} ${pe}V${TOPO_DO_TESTEMUNHO}Z`}
          fill="url(#corte-volume)"
        />
        <ellipse cx={CX} cy={TOPO_DO_TESTEMUNHO} rx={RAIO} ry={RAIO * ELIPSE} className="fill-stone" />

        {CAMADAS.map((c) => (
          <text
            key={c.nome}
            x={CX + LADO * DX + 14}
            y={CY + ((c.topo + c.fundo) / 2) * K + 6}
            className="fill-forest-ink font-semibold"
            fontSize={18}
          >
            {c.nome}
          </text>
        ))}
      </svg>
    </div>
  );
}
