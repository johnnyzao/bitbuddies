# Registo da consolidação Habblaud

Comparação com a revisão `faa1a012b5fbf632c66dc6801c5383e53a542406`, guardada em `.runtime/pinned-origin-faa1a012/`. Os avisos mantêm-se. Esta passagem não encerra a revisão de proveniência.

## O que saiu

| Ficheiro | Código retirado e prova |
| --- | --- |
| `shared/daystats.ts` | `fileDaysForQuery`. O consumidor na referência era o antigo leitor TypeScript de estatísticas, que já não existe na árvore ativa. |
| `shared/github.ts` | `githubEventKey`. O consumidor na referência era o modelo TypeScript de avisos. Na árvore ativa, o nome só ocorria na declaração. |
| `bitbuddies-frontend/src/world/social/gathering.ts` | `GESTURE_EMOJI`. Não tinha referências na árvore, e o jogo ativo usa `GESTURE_ICON` através de `office-hand-game.ts`. |

A procura incluiu referências dentro dos próprios ficheiros, testes, scripts e entradas de build. A comparação nativa antes/depois confirmou os mesmos 119 ficheiros por caminho e SHA-256. Os nomes com hash dos bundles não são contabilizados como código removido.

## Substituições reunidas

| Fluxo | Implementação e prova |
| --- | --- |
| Vida social | `world/social/{gathering,lines,persona}.ts` e `world/sim/character.ts`. Mantiveram-se as atividades, as conversas, as reservas e o salto de recuperação. A prova guardada comparou 2 081 casos e 20 080 quadros. |
| Interface, histórico e anexos | Ficha, Dock, teclado e cópia no cliente. Registos Claude/Codex em `sources/history_records.rs` e resolução em `deliveries/file_resolution.rs`. As provas isoladas cobrem formatos antigos, paginados e compactados, cópia integral e recusas por política e por raiz. |
| Permissões, gravações e entregas | Encaminhamento e reconciliação em `permissions/`, leitura e projeção em `net/timeline-{archive,scene}.ts` e composição de entregas em `deliveries/turns.rs`. As provas guardadas incluem 16 ensaios de permissões e 7 200 procuras em 30 arquivos sintéticos. |
| Ferramentas de desenvolvimento | `tools/static.ts` no frontend e `scripts/{demo-timeline,i18n-check,release}.ts`, com cobertura em `scripts/tooling.test.ts`. Mantiveram-se os comandos e a CI informativa. A sequência de publicação foi testada com Git e GitHub simulados. |

O candidato integrado Linux x64 reúne o cliente e o executável Rust em 896 ficheiros. Inclui a montagem e a pintura aprovadas, com a animação de perda de Tostões. Não é uma imagem Docker publicada.

## Verificação e pontos em aberto

Passaram 940 testes TypeScript, 117 Rust em Linux, o `typecheck`, `cargo check --locked --workspace` e cinco testes de avisos. O servidor empacotado serviu os mesmos bytes do cliente. Num contentor sem rede e com perfis sintéticos, confirmou-se o arranque Claude na pasta escolhida com dois anexos na ordem pedida, a retoma da mesma sessão em PTY, a transcrição de áudio e a leitura de uma gravação. No Chrome, a Ficha rápida leu a atividade desse servidor, permitiu escolher uma hora e repor a sessão inteira a 390 e 1 440 px.

A comparação isolada repetiu a própria referência antes de comparar com o candidato. Com o relógio e os quadros controlados, os resultados da chegada e os píxeis de Natal, Halloween e da transição Dia/Noite coincidiram em quatro cenários, a 390 e 1 440 px. A prova de origem da pintura inclui ainda 72 fotogramas e 244 casos de pintores, 144 deles dedicados à perda de Tostões. As diferenças anteriores não foram reproduzidas neste ensaio controlado.

Compararam-se os 894 ficheiros estáticos realmente servidos pelo live na versão da Ficha rápida. Coincidem 883 com o candidato, incluindo 826 ficheiros protegidos do Circuit, da galeria e dos avisos. Diferem a entrada e os bundles do cliente, o executável e o índice Rust que identifica esse executável. O ficheiro MIT na raiz e os 258 ficheiros de licenças Rust mantêm os mesmos bytes. Em leitura, o Chrome confirmou as pontes Claude e Codex, o histórico de ambos, o acesso a um anexo e a procura e o regresso ao direto numa gravação real. Esta sessão não publicou nem reiniciou o live.

Os perfis, o volume, as gravações, o Circuit, a galeria, o World de rede, os plugins Claude e a R09 guardada ficaram intactos. Os novos bilhetes ancorados continuam fora desta entrega. Nenhuma perda de comportamento foi aceite, e a proveniência do código restante continua em aberto.

O arquivo `bitbuddies-candidato-linux-x64.tar.gz`, o manifesto e as provas estão em `.runtime/habblaud-consolidacao/integrated-v2/`. Os SHA-256 dos 896 ficheiros foram novamente verificados dentro do arquivo. O [relatório de avisos](PROVENIENCIA.md) detalha as substituições, os ficheiros e os ensaios por sessão.
