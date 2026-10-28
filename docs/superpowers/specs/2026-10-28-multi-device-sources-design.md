# Dispositivos salvos e fontes de captura

## Intenção

Permitir cadastrar mais de um aparelho Android por ADB, escolher suas opções de transmissão e conectar a partir de uma lista. Ao abrir o app, continuar tentando reconectar automaticamente ao último aparelho conectado com sucesso.

## Objetivos

- Mostrar os aparelhos salvos na tela de conexão e permitir adicionar um aparelho com nome, IP e porta ADB.
- Ao tocar num aparelho, abrir uma folha modal com resolução, bitrate, fonte de vídeo (tela, câmera frontal ou traseira), zoom 0,7× quando suportado, e fonte de áudio (saída interna ou microfone).
- Guardar as opções individualmente para cada aparelho no MMKV já usado pelo app.
- Conectar com as opções escolhidas e iniciar a sessão scrcpy correspondente.
- Retomar o último aparelho conectado com sucesso na próxima abertura, mantendo o comportamento atual.
- Preservar o pareamento ADB sem fio; o código temporário de seis dígitos não é salvo.

## Fora de escopo

- Descoberta automática de aparelhos, sincronização em nuvem ou várias conexões simultâneas.
- Consultar a capacidade de cada câmera antes de abrir a sessão. Fontes indisponíveis devem produzir um erro recuperável e claro.

## Restrições e compatibilidade

- O servidor scrcpy embutido permanece na versão 5.0.1 e o cliente de protocolo precisa continuar alinhado a essa versão.
- O scrcpy oferece câmera a partir do Android 12 e captura de áudio a partir do Android 11. O app não tem hoje uma consulta de capacidades do aparelho; a interface explica a disponibilidade e trata falhas sem corromper a lista ou as preferências.
- Interpretação proposta para áudio: o áudio selecionado é reproduzido no aparelho controlador durante a sessão. Usar PCM bruto do servidor e reprodução nativa Android mantém os pacotes fora do JavaScript.
- A câmera 0,7× é uma opção solicitável quando a fonte é câmera; o scrcpy pode ajustar o valor solicitado à faixa de zoom anunciada pela câmera. Se a inicialização da câmera falhar, a sessão explica os requisitos do Android/câmera e mantém o perfil salvo para nova tentativa com outra fonte ou zoom.
- Projeto Expo SDK 57, React Native 0.86, módulo Kotlin local, armazenamento Zustand/MMKV. Uma alteração nativa precisa de novo build de desenvolvimento.

## Abordagens

1. **Lista na tela de conexão, perfis por aparelho e configuração em folha modal (recomendada).** Estende o MMKV e a tela já existentes; conserva a reconexão automática e limita mudanças de navegação. O bridge nativo passa a encaminhar as opções de fonte e a consumir o canal de áudio.
2. **Tela separada de gerenciamento e banco de dados novo.** Isola melhor uma biblioteca grande de aparelhos, mas acrescenta navegação e migração sem necessidade para o fluxo atual.
3. **Somente controles visuais no JavaScript.** Seria menor, mas câmera e áudio não funcionariam porque hoje o bridge força a tela e desativa o áudio; não atende ao pedido.

A recomendação é a primeira abordagem, em linha com a lista e o modal pedidos e com o armazenamento local já instalado.

## Comportamento e implementação propostos

- Evoluir o `ConnectionScreen` para listar aparelhos persistidos e abrir um formulário de cadastro pelo botão de adicionar. Ao salvar, impedir duplicatas pelo par IP/porta e manter o código de pareamento apenas em memória.
- Reutilizar o armazenamento MMKV de `connectionStore`. Migrar o perfil atual para um aparelho salvo, mantendo IP, porta, resolução/bitrate e `autoConnectOnLaunch`.
- Abrir uma folha modal ao tocar num aparelho. Alterações das opções daquele aparelho são persistidas; a ação principal fecha a folha, conecta e abre a sessão.
- Registrar o aparelho como último conectado somente depois de `connectTarget` concluir. No início do app, usar esse registro e suas opções para a tentativa automática existente.
- Estender os tipos TypeScript e a API do módulo Kotlin com fonte de vídeo, orientação da câmera, zoom e fonte de áudio. O servidor recebe `video_source`, `camera_facing`, `camera_zoom`, `audio=true`, `audio_codec=raw` e `audio_source` conforme as escolhas.
- Abrir os sockets em ordem de vídeo, áudio e controle. Ler os quadros PCM 48 kHz estéreo do canal de áudio e reproduzi-los por `AudioTrack`; encerrar player e sockets junto com a sessão. Falha/indisponibilidade do canal de áudio mantém o vídeo ativo.
- Usar os componentes universais de `@expo/ui` compatíveis com SDK 57 para a folha e os seletores; o restante da lista e dos campos continua no estilo React Native já usado.

## Decisões propostas para aprovação

- A escolha de microfone/áudio interno reproduz o áudio no celular controlador. Essa interpretação foi adotada porque dá efeito funcional à seleção da fonte; pode ser corrigida antes da implementação.
- As opções por aparelho são salvas ao serem alteradas e também ao conectar. Uma falha de conexão não altera qual aparelho foi registrado como último conectado.
