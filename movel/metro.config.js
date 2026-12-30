// Metro do aplicativo de campo.
// - `@/lib/*` aponta para `../app/lib/*` (código puro compartilhado com o site; ver a guarda de pureza em
//   app/lib/campo/__tests__/pureza_movel.test.ts).
// - Bibliotecas só em `movel/node_modules`: um arquivo de `app/lib` que importa um pacote (ex.: `zod`) é resolvido
//   como se estivesse em `movel/`, nunca em `app/node_modules` (outra versão de React, por exemplo).
const { getDefaultConfig, mergeConfig } = require("@react-native/metro-config");
const path = require("node:path");

const raiz = __dirname;
const appLib = path.resolve(raiz, "../app/lib");

module.exports = mergeConfig(getDefaultConfig(raiz), {
  watchFolders: [appLib],
  resolver: {
    nodeModulesPaths: [path.resolve(raiz, "node_modules")],
    resolveRequest: (contexto, nome, plataforma) => {
      if (nome.startsWith("@/lib/")) {
        return contexto.resolveRequest(contexto, path.join(appLib, nome.slice("@/lib/".length)), plataforma);
      }
      const pacote = !nome.startsWith(".") && !path.isAbsolute(nome);
      const deFora = contexto.originModulePath.startsWith(appLib + path.sep);
      if (pacote && deFora) {
        return contexto.resolveRequest({ ...contexto, originModulePath: path.join(raiz, "index.js") }, nome, plataforma);
      }
      return contexto.resolveRequest(contexto, nome, plataforma);
    },
  },
});
