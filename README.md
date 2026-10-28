# Scrcpy Android

Aplicativo Android em Expo/React Native para conectar a outro aparelho por ADB TCP, mostrar o vídeo do scrcpy e encaminhar toques e gestos multi-touch. O pareamento da Depuração sem fio é opcional.

## Requisitos

- Aparelho controlador com Android 7 ou superior.
- Aparelho alvo na mesma rede; para conexão direta, o `adbd` deve estar ouvindo por TCP. O pareamento sem fio do Android 11 ou superior também é aceito.
- Os dois aparelhos na mesma rede local Wi-Fi.
- Node.js e Android SDK instalados para gerar o build de desenvolvimento.

O app usa Expo SDK 57, React Native 0.86 e um módulo Kotlin local. Ele precisa de um build de desenvolvimento próprio; Expo Go não inclui essa ponte nativa.

As fontes de câmera e áudio e os controles nativos de opções desta versão exigem um novo build de desenvolvimento. Instale esse build no controlador antes de usar as novas opções; uma atualização OTA de JavaScript não adiciona o código nativo necessário.

## Preparar e executar

```sh
npm install
./node_modules/.bin/expo prebuild --platform android
./node_modules/.bin/expo run:android
```

Depois de instalar o build no controlador, inicie o Metro em modo development client:

```sh
npm start
```

## Build de preview e atualizações OTA

O projeto está vinculado ao EAS Update. Gere o APK de preview com:

```sh
npx eas-cli@latest build --platform android --profile preview
```

O perfil `preview` gera APK para distribuição interna e usa o canal `preview`. Para publicar alterações JavaScript e assets compatíveis com o código nativo instalado:

```sh
npx eas-cli@latest update --channel preview --message "Descrição da alteração" --environment preview
```

Atualizações OTA não incluem mudanças Kotlin ou outras alterações nativas; essas mudanças exigem outro build. O runtime segue a versão do app (`appVersion`), então incremente `expo.version` quando publicar um novo runtime nativo.

O projeto usa Continuous Native Generation. A pasta `android/` é gerada pelo `prebuild` e fica fora do controle de versão.

## Parear e conectar

Para conectar diretamente, configure o aparelho alvo para disponibilizar o ADB por TCP (em aparelhos com root, normalmente na porta `5555`) e mantenha os dois aparelhos na mesma rede. Na tela inicial, toque em **Adicionar**, informe um nome opcional, o IP e a porta ADB; se a porta ficar vazia, o app usa `5555`. O dispositivo fica salvo localmente para as próximas aberturas.

Se preferir o fluxo de Depuração sem fio do Android 11 ou superior:

1. Abra **Opções do desenvolvedor → Depuração sem fio** e mantenha o recurso ativo.
2. Na tela principal, anote o endereço IP e a **porta de conexão ADB**.
3. Abra **Parear dispositivo com código** e anote a **porta de pareamento** e o código temporário de seis dígitos.
4. No app, expanda **Pareamento sem fio (opcional)** ao adicionar o dispositivo e informe a porta de pareamento e o código. A porta ADB continua separada da porta de pareamento.

O código é apagado após cada tentativa e nunca é armazenado pelo app. A identidade ADB fica no armazenamento privado do controlador. Depois de conectar, o app inicia o servidor scrcpy 5.0.1 no alvo. Toques, arrastos e gestos multi-touch dentro da imagem são enviados pelo módulo Kotlin.

Os dispositivos e suas opções ficam no armazenamento privado do controlador usando Zustand `persist` com React Native MMKV. Toque em **Conectar** na lista para iniciar com um toque usando as opções salvas, ou toque no nome do aparelho para abrir os ajustes e conectar por lá. As alterações dos ajustes são salvas apenas para aquele aparelho. Use **Remover dispositivo** no painel para apagar o perfil; se ele era o último conectado, a próxima abertura fica sem destino automático até outra conexão bem-sucedida.

Depois de uma conexão ADB bem-sucedida, o app marca o aparelho como **ÚLTIMO** e habilita a reconexão automática. Na próxima abertura, faz uma única tentativa com o IP, a porta e as opções daquele aparelho; uma tentativa que falha não muda esse destino e permite tentar novamente pelo botão **Conectar**. O código temporário de pareamento continua apenas em memória. Faça o pareamento de novo se a identidade ADB do controlador for removida ou se o aparelho alvo deixar de confiar nela.

No painel do dispositivo, escolha a tela ou a câmera frontal/traseira, áudio interno ou microfone, resolução e bitrate. O zoom `0.7×` é oferecido para a câmera e depende do suporte do aparelho alvo; o scrcpy pode ajustá-lo ao zoom suportado pela câmera, por exemplo `1×`. Captura de câmera requer Android 12 ou superior no alvo; captura de áudio requer Android 11 ou superior, e alguns apps impedem que o áudio interno seja gravado. Se o IP ou a porta ADB mudarem, remova e adicione novamente o perfil com o endpoint atualizado.

## Escopo do MVP

- Vídeo H.264/H.265 decodificado por callbacks do `MediaCodec` em uma `SurfaceView` nativa; a saída pronta é apresentada mesmo sem novos pacotes de rede.
- Perfil inicial equilibrado: resolução máxima de 1280 pixels, taxa de bits de 4 Mbit/s e limite de 30 fps.
- Por aparelho, escolha a fonte de vídeo e áudio, os perfis Qualidade, Equilibrado ou Rede instável e, em Ajustes detalhados, personalize resolução máxima, taxa de bits, FPS, codec H.264/H.265 e preferência por decoder de hardware.
- H.265 depende de encoder no aparelho acessado e decoder HEVC no controlador; se falhar, escolha H.264.
- Eventos de toque permanecem no caminho nativo; quadros de vídeo não passam pelo JavaScript.
- No Android 10 ou superior, o decoder tenta usar hardware quando essa opção é escolhida e volta à seleção automática se não encontrar ou iniciar um decoder compatível.
- No Android 11 ou superior, o decoder solicita baixa latência quando o codec declara suporte e tenta novamente sem essa opção se a configuração falhar. Rajadas substituem o quadro decodificado pendente por um mais recente; os pacotes comprimidos preservam a ordem e a fila continua limitada.
- A fila de quadros é limitada; quando enche, a leitura TCP aguarda espaço para aplicar backpressure em vez de descartar quadros.
- Vários dispositivos salvos com configurações próprias; uma conexão/sessão ativa por vez.
- A sessão é encerrada ao desconectar, sair da tela de espelhamento ou enviar o app ao segundo plano.

Teclado, área de transferência, gravação, descoberta automática e streaming em segundo plano não fazem parte desta versão.

## Dependências e avisos

- [scrcpy](https://github.com/Genymobile/scrcpy), servidor v5.0.1, distribuído sob Apache License 2.0. O artefato e seu SHA-256 verificado acompanham o aviso em `modules/scrcpy-bridge/android/src/main/assets/scrcpy-server.NOTICE`; a licença está em `LICENSE-scrcpy.txt` no mesmo diretório.
- [Kadb](https://github.com/flyfishxu/Kadb), versão 1.3.0, usado para ADB sem fio sob Apache License 2.0; uma cópia da licença está em `modules/scrcpy-bridge/android/src/main/assets/LICENSE-kadb.txt`.

O cliente de protocolo acompanha a versão fixada do servidor. Ao atualizar o artefato scrcpy, atualize e valide também os protocolos de vídeo e controle.

## Logs remotos de diagnóstico

Para investigar travamentos, mantenha esta máquina conectada à rede Wi-Fi com o IP `192.168.3.167` e inicie o receptor:

```sh
npm run logs:server
```

O receptor escuta somente em `192.168.3.167:6767`. Confira `http://192.168.3.167:6767/health` e acompanhe o arquivo diário durante a reprodução:

```sh
tail -F debug-logs/$(date -u +%F).ndjson
```

O app envia em lote logs JavaScript e métricas agregadas do vídeo. O receptor mantém os arquivos por sete dias. IPs IPv4, códigos de seis dígitos, chaves com nomes de credenciais e conteúdo de tela/toque são omitidos ou redigidos. O transporte usa HTTP na rede local; mantenha o receptor acessível apenas na rede confiável e não compartilhe arquivos de log sem revisá-los.

`Scrcpy decoder selected` identifica hardware, modo assíncrono e suporte/ativação de baixa latência. `Scrcpy video metrics` registra quadros recebidos, enviados ao decoder, decodificados, substituídos na apresentação e pedidos de renderização. `Scrcpy video timing` separa espera na fila, entrada→saída do decoder, recepção→renderização e entrega à superfície. `relativeTransportLagMs` mede crescimento do atraso em relação à melhor chegada observada; não é uma medida absoluta de latência entre aparelhos. Pausas de recepção também podem ser normais quando a tela não muda. Os callbacks de renderização são amostras informativas do Android e podem chegar agrupados ou faltar para alguns quadros.

Para verificar a lógica de callbacks com um loop Android simulado e as APIs reais (requer Java, cache Kotlin do Gradle e Android SDK 36):

```bash
python scripts/test-video-decoder.py
python scripts/test-video-decoder.py --android-api
npm run lint
npx tsc --noEmit
```

Os testes simulados verificam saída independente, seleção do quadro recente, fila limitada, retomada/encerramento e relógios. Fluidez, compatibilidade do codec e latência real precisam ser observadas nos aparelhos físicos com o APK de preview.
