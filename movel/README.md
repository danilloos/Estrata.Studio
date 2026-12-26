# Estrata Campo (aplicativo de campo, Android)

Aplicativo de campo do Estrata: registro de janela de pavimento e de testemunho, com envio quando há sinal. React Native puro (sem Expo) com TypeScript. Só Android, por arquivo instalável (sem loja). Não há pasta `ios/`.

Esta pasta tem `package.json` e `package-lock.json` próprios. Bibliotecas só em `movel/node_modules`. O código puro compartilhado com o site vem de `app/lib` pelo apelido `@/lib/*`. A lista do que o aplicativo pode importar e a guarda que a vigia estão em `app/lib/campo/__tests__/pureza_movel.test.ts`.

O nome do aplicativo na tela é "Estrata Campo" e o pacote do Android é `br.eng.vdcstudio.estrata.campo`. O aplicativo não pede nenhuma permissão. A variante de depuração pede só a internet, para falar com o servidor de desenvolvimento.

## Regra: pacote de terceiro só dentro de contêiner

Instalar biblioteca e rodar qualquer programa que veio de pacote (`npm`, Metro, Gradle) acontece só dentro de um contêiner. Monte no contêiner apenas esta pasta (`movel/`) e, só para leitura, `app/lib` e `app/package.json`. Nunca monte a pasta pessoal.

Os comandos abaixo partem da raiz do repositório e usam Docker.

```
RAIZ="$(pwd)"
NODE="docker run --rm -u $(id -u):$(id -g) -e HOME=/tmp/h \
  -v $RAIZ/movel:/w/movel -v $RAIZ/app/lib:/w/app/lib:ro -v $RAIZ/app/package.json:/w/app/package.json:ro \
  -w /w/movel node:24-bookworm-slim"
```

## Tipos, testes e pacote do JavaScript

```
$NODE npm ci
$NODE npm run tipos
$NODE npm test
$NODE npm run empacotar
```

`npm run empacotar` gera o JavaScript do Android em `movel/dist/` (sem servidor; é o que o GitHub confere). Essa pasta não vai para o repositório.

## Compilar o APK de teste

O APK de teste leva o JavaScript dentro dele e é assinado com a chave de depuração que o Android cria sozinho na máquina que compila. Serve só para ver o aplicativo abrir. Não serve para distribuir.

1. Prepare a imagem do SDK do Android (uma vez; ocupa cerca de 3 GB, mais o que o Gradle baixa):

```
docker build -t estrata-campo-android:teste - < movel/Dockerfile.android
docker volume create estrata-campo-cache
docker run --rm -v estrata-campo-cache:/cache alpine sh -c 'mkdir -p /cache/home /cache/gradle && chmod -R 777 /cache'
```

2. Rode `npm ci` (acima) e compile:

```
docker run --rm -u $(id -u):$(id -g) -e HOME=/cache/home -e GRADLE_USER_HOME=/cache/gradle \
  -v estrata-campo-cache:/cache \
  -v $RAIZ/movel:/w/movel -v $RAIZ/app/lib:/w/app/lib:ro \
  -w /w/movel/android estrata-campo-android:teste \
  ./gradlew assembleRelease --no-daemon -PreactNativeArchitectures=arm64-v8a
```

O volume `estrata-campo-cache` guarda o cache do Gradle e a chave de depuração. Ele fica fora do repositório. A primeira compilação baixa bastante coisa e demora; as seguintes são mais rápidas.

3. O APK sai em `movel/android/app/build/outputs/apk/release/app-release.apk` (pasta fora do repositório).

`arm64-v8a` serve para quase todo celular atual. Para emulador de computador, use `x86_64`.

## Instalar no celular

1. No aparelho, ligue a depuração por USB (Opções do desenvolvedor) e conecte o cabo.
2. No computador, com o `adb` do Android instalado: `adb install -r movel/android/app/build/outputs/apk/release/app-release.apk`.
3. Sem `adb`: copie o APK para o aparelho, abra o arquivo e permita "instalar apps desconhecidos" para o aplicativo de arquivos.
4. Abra "Estrata Campo". A tela mostra o nome e a versão.

## Servidor de desenvolvimento (opcional)

Para ver mudanças de código na hora, compile a variante de depuração (`./gradlew assembleDebug`), instale e rode `npm start` (o Metro) numa máquina que o celular alcance. A variante de depuração aceita tráfego sem criptografia só para isso. O APK de teste (release) não aceita.

## Chave de assinatura

A chave de assinatura do arquivo instalável NUNCA entra no repositório (nem `.jks`, nem `.keystore`, nem senha). Ela fica guardada no servidor, fora do repositório e da conversa. O projeto não traz nenhuma chave: o APK de teste usa a chave de depuração criada na máquina de quem compila.
