import type { Config } from "tailwindcss";

/**
 * PaviCycle.Studio — Tailwind config (T-84, rebranding VDC × Lattice).
 *
 * Origem canônica: `DESIGN.md` (tokens de design). CSS vars em app/globals.css.
 *
 * Regra do projeto (Plano §3.1): nenhum valor de cor/fonte hardcoded fora
 * deste config.
 *
 * Tokens Studio — `parchment`, `forest`, `accent`, `status`, `section`,
 * `chart`… é a única camada de cor deste config. A camada COMPAT (`brand-*`,
 * `graphite`, `gray-*`, `success/attention/danger/sync`, `input-bg`) foi
 * removida em T-89 (2026-08-24) — 137 usos em 46 arquivos migrados pro nome
 * Studio equivalente antes da remoção (ver Handoff §Fatia 7). `hover-*`
 * sobrevive: cor própria, nunca foi alias de nada.
 *
 * Slash-alpha: cores em CANAIS — `rgb(var(--x) / <alpha-value>)` — para que
 * `bg-forest-ink/40` GERE CSS. Exceções (`border-subtle`/`border-input`/
 * `data`) têm alpha embutida na própria var e seguem como `var()` direto.
 */
const config: Config = {
  content: [
    "./app/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
    "./lib/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        // ---- Camada 1: tokens Studio -------------------------------------
        parchment: "rgb(var(--parchment) / <alpha-value>)",
        paper: "rgb(var(--paper) / <alpha-value>)",
        forest: {
          ink: "rgb(var(--forest-ink) / <alpha-value>)",
          hover: "rgb(var(--forest-ink-hover) / <alpha-value>)",
        },
        lichen: "rgb(var(--lichen) / <alpha-value>)",
        stone: "rgb(var(--stone) / <alpha-value>)",
        mist: "rgb(var(--mist) / <alpha-value>)",
        slate: "rgb(var(--slate) / <alpha-value>)",

        // Acento por tenant — repintado em runtime pelo provider (T-85).
        accent: {
          50: "rgb(var(--accent-50) / <alpha-value>)",
          300: "rgb(var(--accent-300) / <alpha-value>)",
          500: "rgb(var(--accent-500) / <alpha-value>)",
          700: "rgb(var(--accent-700) / <alpha-value>)",
          900: "rgb(var(--accent-900) / <alpha-value>)",
        },

        meadow: "rgb(var(--meadow) / <alpha-value>)",
        amber: "rgb(var(--amber) / <alpha-value>)",
        saffron: "rgb(var(--saffron) / <alpha-value>)",

        // Status — FIXO, nunca por tenant.
        status: {
          "ok-text": "rgb(var(--status-ok-text) / <alpha-value>)",
          "ok-dot": "rgb(var(--status-ok-dot) / <alpha-value>)",
          "ok-bg": "rgb(var(--status-ok-bg) / <alpha-value>)",
          "warn-text": "rgb(var(--status-warn-text) / <alpha-value>)",
          "warn-dot": "rgb(var(--status-warn-dot) / <alpha-value>)",
          "warn-bg": "rgb(var(--status-warn-bg) / <alpha-value>)",
          "block-text": "rgb(var(--status-block-text) / <alpha-value>)",
          "block-dot": "rgb(var(--status-block-dot) / <alpha-value>)",
          "block-bg": "rgb(var(--status-block-bg) / <alpha-value>)",
          "draft-text": "rgb(var(--status-draft-text) / <alpha-value>)",
          "draft-dot": "rgb(var(--status-draft-dot) / <alpha-value>)",
          "draft-bg": "rgb(var(--status-draft-bg) / <alpha-value>)",
        },

        // Pastéis de seção (D22) — só em card contido.
        section: {
          overview: "rgb(var(--section-overview) / <alpha-value>)",
          chain: "rgb(var(--section-chain) / <alpha-value>)",
          lab: "rgb(var(--section-lab) / <alpha-value>)",
          registry: "rgb(var(--section-registry) / <alpha-value>)",
        },
        support: {
          buttercream: "rgb(var(--support-buttercream) / <alpha-value>)",
          sage: "rgb(var(--support-sage) / <alpha-value>)",
          petal: "rgb(var(--support-petal) / <alpha-value>)",
        },

        // Camada de dado — multicor categórico (D26).
        chart: {
          forest: "rgb(var(--chart-forest) / <alpha-value>)",
          teal: "rgb(var(--chart-teal) / <alpha-value>)",
          olive: "rgb(var(--chart-olive) / <alpha-value>)",
          plum: "rgb(var(--chart-plum) / <alpha-value>)",
          saffron: "rgb(var(--chart-saffron) / <alpha-value>)",
          iris: "rgb(var(--chart-iris) / <alpha-value>)",
          cyan: "rgb(var(--chart-cyan) / <alpha-value>)",
          lichen: "rgb(var(--chart-lichen) / <alpha-value>)",
        },

        // Hover de linha/card — cor própria, não alias de nenhum outro token.
        hover: {
          row: "rgb(var(--hover-row) / <alpha-value>)",
          "card-alt": "rgb(var(--hover-card-alt) / <alpha-value>)",
        },
      },
      borderColor: {
        // Alpha embutida na var (rgba) — var() direto, sem slash.
        subtle: "var(--border-subtle)",
        input: "var(--border-input)",
        data: "var(--data-border)",
      },
      fontFamily: {
        // `display` mantém o nome da utility herdada (.font-display) — só o
        // valor mudou: fonte anterior → Space Grotesk.
        display: ['"Space Grotesk"', "system-ui", "sans-serif"],
        sans: ["Inter", "system-ui", "sans-serif"],
        mono: ['"IBM Plex Mono"', "SFMono-Regular", "Consolas", "monospace"],
      },
      fontWeight: {
        regular: "400",
        medium: "500",
        semibold: "600",
        bold: "700",
      },
      fontSize: {
        // ---- Escala de MARKETING (só login, público, vazio grande) -------
        "mkt-display": ["72px", { lineHeight: "0.90", letterSpacing: "-1.73px" }],
        "mkt-heading": ["47px", { lineHeight: "1.00", letterSpacing: "-1.13px" }],
        "mkt-sub": ["19px", { lineHeight: "1.20" }],
        "mkt-body": ["16px", { lineHeight: "1.30" }],
        "mkt-caption": ["11px", { lineHeight: "1.30", letterSpacing: "0.88px" }],
        // ---- Escala de APLICAÇÃO (as telas operacionais) -----------------
        "app-h1": ["26px", { lineHeight: "1.10", letterSpacing: "-0.5px" }],
        "app-h2": ["20px", { lineHeight: "1.20", letterSpacing: "-0.3px" }],
        "app-card": ["16px", { lineHeight: "1.25" }],
        "app-body": ["14px", { lineHeight: "1.40" }],
        "app-label": ["12px", { lineHeight: "1.30" }],
        "app-eyebrow": ["11px", { lineHeight: "1.30", letterSpacing: "0.88px" }],
        "app-cell": ["13px", { lineHeight: "1.20" }],
        // ---- Escala fina (sem equivalente 1:1 na escala app-*) -----------
        "label-xs": ["10.5px", { lineHeight: "14px", letterSpacing: "0.06em" }],
        "label-sm": ["11px", { lineHeight: "14px", letterSpacing: "0.06em" }],
        caption: ["11.5px", "15px"],
        "body-xs": ["12.5px", "16px"],
        "body-sm": ["13.5px", "18px"],
      },
      borderRadius: {
        // Lattice: nenhum canto vivo em elemento interativo.
        sm: "7px",
        DEFAULT: "7px",
        md: "12px", // input
        input: "12px",
        lg: "14px", // card
        card: "14px",
        badge: "22px",
        xl: "22px",
        pill: "29px",
        full: "9999px",
      },
      boxShadow: {
        // Elevação Lattice (D25) — substitui a borda em card.
        lattice: [
          "0 12px 12px -6px rgba(0,31,31,.04)",
          "0 6px 6px -3px rgba(0,31,31,.04)",
          "0 3px 3px -1.5px rgba(0,31,31,.04)",
          "0 1px 1px -0.5px rgba(0,31,31,.08)",
          "0 0 0 1px rgba(0,31,31,.04)",
        ].join(", "),
        // Card de overlay (auth) — elevação própria, mais forte que .elev-lattice.
        modal: "0 30px 60px -20px rgba(0,31,31,.35)",
      },
      transitionTimingFunction: {
        // Movimento Lattice: sem mola.
        lattice: "cubic-bezier(.2,.8,.2,1)",
      },
      transitionDuration: {
        state: "150ms",
        panel: "220ms",
      },
      backgroundImage: {
        // Halo (D23) — SÓ login e loader de marca.
        halo: "var(--halo)",
      },
    },
  },
  plugins: [],
};

export default config;
