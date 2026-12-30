# PaviTrack.Studio — Dockerfile DEV (next dev + HMR via polling p/ Docker Desktop Windows)
# Single-stage — mount do código como volume (HMR reflete mudanças instantaneamente)
# T-214 C-20: Node 20 saiu de suporte; mesma major do Dockerfile.prod.
FROM node:24-alpine

WORKDIR /app

# Instala apenas deps (node_modules fica em volume anônimo p/ persistir entre rebuilds)
COPY package.json package-lock.json* ./
# vendor/ antes do npm ci: o xlsx é instalado do arquivo guardado no repositório (file:vendor/...).
COPY vendor ./vendor
RUN npm ci --include=dev

# Código é montado via docker-compose (bind mount ./app:/app)
EXPOSE 3000

# HMR precisa escutar em todas as interfaces (não só localhost) p/ acessível do host
# WATCHPACK_POLLING=true necessário no Docker Desktop Windows (inotify não funciona)
ENV HOST=0.0.0.0
ENV PORT=3000
ENV WATCHPACK_POLLING=true
ENV CHOKIDAR_USEPOLLING=true

CMD ["npm", "run", "dev"]
