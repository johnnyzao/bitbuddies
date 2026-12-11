# Proveniência e avisos do BitBuddies

Este relatório descreve o conteúdo e os avisos da distribuição atual. As versões anteriores conservam os avisos com que foram arquivadas.

## Decisão por artefacto

| Artefacto | Licenças e avisos |
| --- | --- |
| Código-fonte | MIT dos contribuidores do BitBuddies, com os avisos próprios dos recursos e das dependências incluídas. |
| Escritório e Circuit | Licença MIT do BitBuddies nas duas entradas. As fontes, o xterm e os auxiliares do bundle conservam os avisos próprios. |
| Docker | Licença da aplicação, do frontend e do executável, mais o inventário de licenças Rust. A variante `with-gallery` inclui também os avisos dos recursos da galeria. |
| Executável Rust | `--license` imprime a licença MIT do BitBuddies. |
| Plugins Claude | Cada pacote inclui a sua licença MIT e o manifesto do respetivo plugin. |
| Galeria | Avisos próprios das fontes, Three.js e Simple Icons. [Proveniência da galeria](proveniencia-galeria.md) |
| Prévia R09 | Avisos próprios dos recursos. A prévia conserva-se no arquivo de fontes e não integra a galeria publicada. [Auditoria da prévia](../identity/circuit/r09-proposta-ui/PROVENIENCIA.md) |

O arquivo de fontes é comparado com a árvore do Git. O inventário do frontend regista os módulos e ficheiros emitidos. As imagens Docker são verificadas por camada para confirmar quais os binários, ficheiros estáticos e avisos que distribuem. [Verificação do arquivo de fontes](SOURCE-ARCHIVE.md)

## Verificação da entrada do escritório e da demonstração

O escritório, a demonstração e a reprodução usam a mesma entrada do navegador. Os ensaios usam sessões sintéticas para verificar ambiente, agentes, pedidos e regresso à vista em direto.

## Simulação e convívio com paridade

A simulação conserva os percursos, reservas, estados e regras dos jogos. Os dados gravados continuam legíveis e as falas atuais fazem parte dos catálogos do BitBuddies.

## Base visual do escritório e controlos de reprodução

Os controlos usam o tema do BitBuddies. A reprodução lê o formato v1 e reconstrói os estados gravados usando o relógio do cenário.

## Compatibilidade de gravações, permissões e entregas

A cobertura verifica a leitura de gravações, o encaminhamento de decisões e o acesso a entregas e anexos. Os formatos usados pelos clientes e pelas gravações anteriores continuam suportados.

## Seletor de projeto para novas sessões

O formulário distingue projetos recentes de pastas escolhidas manualmente e mantém a seleção entre alterações à lista.

## Pedido e anexos de novas sessões

O pedido, os anexos e o ditado são tratados no mesmo formulário, com validação antes de enviar à ponte local.

## Controlos das definições de som

Os controlos permitem ajustar o volume e as categorias de sons sem alterar o motor de áudio.

## Multimédia no website

Os clips `planeamento`, `revisao` e `centro-de-chats` em `website/assets/shots/` são gravações do cliente BitBuddies em cenário de demonstração. A página Farol é um anexo HTML fictício da Sala de Revisão, e a conversa do Centro de chats usa uma transcrição de exemplo. Os MP4 foram comprimidos com FFmpeg. Os posters WebP dos três clips usam capturas de demonstração em modo claro, tal como o README. Não incluem dados de sessões reais.

A imagem `website/assets/shots/inteligencia.webp` reutiliza a captura de demonstração [da Central de Inteligência no README](images/readme/inteligencia.png), em modo Revisão cruzada.

O vídeo `website/assets/shots/turno-do-dia.mp4` combina uma entrada de 1,2 s derivada de `website/assets/shots/turno-da-noite.gif` com os 21 s completos de `BitBuddies-Turno-do-Dia.mp4`, fornecido pelo autor do projeto. A faísca do GIF aciona a aproximação ao circuito e a passagem para o filme original, preservando o seu áudio e os 60 fps. O poster WebP é o primeiro fotograma da entrada, reenquadrado em 16:9. O [script de renderização](../scripts/render-website-ignition.py) recebe o vídeo original e o diretório de saída e usa Pillow e FFmpeg para gerar ambos os recursos em 1280 × 720.

## Capturas do README

A vista geral em `docs/images/readme/escritorio.png` foi capturada no Chrome em modo claro e sem decoração sazonal, com sessões fictícias dos três motores. Os botões de simulação não aparecem na captura.

A [folha de passagem de trabalho](../bitbuddies-frontend/src/ui/work-transfer-sheet.svg) é pixel art original de 16 × 16, criada por GPT-6.2 Astra para as propostas do BitBuddies. A [captura do sinal](images/readme/passar-trabalho-sinal.png) usa um cenário sintético em Chrome do teste de passagem de trabalho, com um pedido fictício ao lado.

O [atlas do Caderno da Receção](../bitbuddies-frontend/src/ui/assets/reception-notebook.png) é pixel art original de 16 × 13 por fotograma, desenhada para o balcão existente. O bilhete e os três traços de tinta são desenhados pelo cliente em CSS e SVG. A [captura do resumo](../website/assets/shots/caderno-rececao.webp) foi feita no Chrome com uma nota simulada do próprio BitBuddies.

A imagem `docs/images/readme/centro-de-chats.webp` foi capturada no Chrome com o cliente BitBuddies em modo de demonstração e uma transcrição fictícia. Os projetos, agentes e dados do painel Sessão são simulados. A imagem da TV da Sala de Revisão reutiliza o poster do vídeo de demonstração do website.
