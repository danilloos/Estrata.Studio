import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import "../instrumentation-client";
import "./globals.css";
import { TopProgressBar } from "@/components/ui/TopProgressBar";
import { AvisoNavegador } from "@/components/ui/AvisoNavegador";
import { VarreduraRascunho } from "@/components/rascunho/VarreduraRascunho";
import { AvisoVersaoNova } from "@/components/shell/AvisoVersaoNova";
import { scriptDeConfiguracao } from "@/lib/instalacao/navegador";
import { emDeployProducao } from "@/lib/deploy-env";
import { ENDOSSO_FABRICANTE, NOME_PRODUTO } from "@/lib/brand";

export const metadata: Metadata = {
  // O cliente é um TENANT do produto, não a marca dele. Nome em `lib/brand.ts`.
  title: NOME_PRODUTO,
  description: `Rastreabilidade e controle tecnológico de pavimento asfáltico. ${ENDOSSO_FABRICANTE}`,
  // T-60 (PWA): instalável — manifest + ícones (ver ADR-002).
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/brand/icons/favicon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/brand/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/brand/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [
      { url: "/brand/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
    ],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: NOME_PRODUTO,
  },
};

// T-60: themeColor na barra do SO (Metadata API — Next 14 usa Viewport).
// T-84: Forest Ink — a estrutura do app é a tinta, não o verde de tenant.
export const viewport: Viewport = {
  themeColor: "#001f1f",
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // T-140: nonce gerado no middleware por request, repassado via header de
  // REQUEST (`x-nonce`) porque `headers()` só enxerga o que o middleware
  // reescreveu na requisição, não o header de resposta que ele também seta.
  // Ausente em dev (CSP só roda em produção, ver `middleware.ts`) — `<script
  // nonce={undefined}>` é um no-op, o atributo simplesmente não é emitido.
  const nonce = (await headers()).get("x-nonce") ?? undefined;

  // T-59a: DSN do Sentry via RUNTIME (não build-time). O docker build do
  // Render não recebe env vars do serviço, então o inlining de NEXT_PUBLIC_*
  // no bundle não é confiável em prod. Este Server Component roda com as
  // env vars de runtime e entrega o DSN ao client antes de qualquer chunk.
  // T-140: CSP permite este inline via nonce por request (script-src
  // 'nonce-...'), não mais 'unsafe-inline'. Vazio → client permanece no-op
  // (mesma semântica do guard em lib/sentry.ts).
  // T-214: build local (`next start`) não manda evento ao Sentry real — o DSN
  // só chega ao browser no deploy de produção.
  const sentryDsn = emDeployProducao() ? (process.env.NEXT_PUBLIC_SENTRY_DSN ?? "") : "";
  // T-149: mesmo motivo do Sentry acima — os 6 componentes de mapa
  // liam NEXT_PUBLIC_MAPTILER_KEY inlinado no bundle, undefined pra sempre em
  // produção porque o Dockerfile do Render não declara ARG pra essa var.
  // Funcionava local (sem Docker, .env.local vira process.env direto) e
  // quebrava só em prod — sintoma clássico dessa classe de bug.
  const maptilerKey = process.env.NEXT_PUBLIC_MAPTILER_KEY ?? "";
  return (
    <html lang="pt-BR" data-scroll-behavior="smooth">
      <head>
        {/* T-84: as duas famílias que aparecem no primeiro paint (corpo e
            marca/H1). IBM Plex Mono não entra — só é usada em dado, abaixo da
            dobra na maioria das telas, e o `font-display: swap` cobre. */}
        <link
          rel="preload"
          href="/fonts/Inter-var.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
        <link
          rel="preload"
          href="/fonts/SpaceGrotesk-500.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
      </head>
      <body>
        <AvisoNavegador nonce={nonce} />
        <script
          nonce={nonce}
          dangerouslySetInnerHTML={{
            __html: scriptDeConfiguracao({
              sentryDsn,
              maptilerKey,
              mapaEstiloUrl: process.env.MAPA_ESTILO_URL,
              mapaEstiloHibridoUrl: process.env.MAPA_ESTILO_HIBRIDO_URL,
            }),
          }}
        />
        <TopProgressBar />
        <VarreduraRascunho />
        <AvisoVersaoNova />
        {children}
      </body>
    </html>
  );
}
