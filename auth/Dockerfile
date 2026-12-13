# Serviço de login (Better Auth) do servidor próprio. Contexto de build: esta pasta (auth/).
#   docker build -t estrata-login ./auth
FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY src ./src
COPY migracoes ./migracoes
# Pasta do JWKS (volume compartilhado com a API de dados): o volume nasce com este dono.
RUN mkdir /jwks && chown node:node /jwks
# Usuário sem privilégio (o `node` da imagem). O serviço só escreve no volume do JWKS, que o compose monta com o dono certo.
USER node
EXPOSE 3000
CMD ["node", "src/index.mjs"]
