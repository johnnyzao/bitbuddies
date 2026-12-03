# Identidade visual do BitBuddies

## Identidade BitBuddies aprovada

O novo nome da aplicação é **BitBuddies**. A dupla do 0 e do 1 transforma os bits em personagens do escritório em pixel art.

| Língua | Slogan |
| --- | --- |
| Português | Dois bits, um beat. |
| Inglês | From bits to buddies. |

O símbolo junta o 0 gelo e o 1 INKEDJAPAN++, com desenho próprio a 16 e 32 px. Cada toque de punhos marca uma troca de posições e o 1 salta por cima do 0. A rotação circular `01 → 10 → 01` tem 12 fotogramas e dura 3,12 s. Com a preferência de movimento reduzido, a marca mostra a pose `01`.

| Cor | HEX | Aplicação |
| --- | --- | --- |
| Gelo | `#A9E9E9` | Face do 0 |
| Sombra do gelo | `#57929C` | Lateral do 0 |
| INKEDJAPAN++ | `#151C1F` | Face do 1 |
| Tom intermédio | `#25333D` | Plano interior da haste do 1 |
| Reflexo suave | `#3B4D58` | Topo escalonado do 1 |
| Azul ardósia escuro | `#4B6071` | Aresta do 1 |
| Azul ardósia | `#687EAA` | Contornos e olhos |
| Gelo claro | `#F2FBFF` | Reflexos e contacto dos punhos |

A pasta da marca contém a [fonte com slogans, cores, grelhas e durações](../../assets/brand/bitbuddies/design.json), os PNGs [16 px](../../assets/brand/bitbuddies/icon-16.png) e [32 px](../../assets/brand/bitbuddies/icon-32.png), a [animação](../../assets/brand/bitbuddies/animated.png) e a [prancha de fotogramas](../../assets/brand/bitbuddies/frames.png). O estudo original da dupla e a animação foram desenvolvidos com GPT‑6.2 Astra. A cor INKEDJAPAN++ é uma aproximação digital amostrada da [imagem da Tonester](https://tonesterpaints.com/cdn/shop/files/tonester-samples-1_9f397ee9-e868-4f0d-a0e2-470698749325.png?v=1782229322).

Para voltar a gerar os PNGs, executar `py identity/assets/brand/bitbuddies/export.py` com Pillow instalado.

### Nomes aprovados da interface (pt-PT)

| Nome anterior | Nome aprovado | O que identifica |
| --- | --- | --- |
| Doca | **Circuito de bits** | Painel que liga projetos, sessões e agentes. |
| Diário de bordo | **Fita de bits** | Registo cronológico da atividade do escritório. |
| Boletim | **Bit de chamada** | [Avisos imediatos do escritório](../../notificacoes/README.md), como entregas, interrupções e pedidos de resposta. |

A decisão é de nomenclatura. A composição, o aspeto e o comportamento dos três elementos mantêm-se.

## Identidade BitBuddies

Primeiro estudo de identidade. A figura aprovada é o [robô ocre](ELENCO-AGENTES.md). O utilizador escolheu a Crista para aprofundar e rejeitou a paleta desta ronda. [Crista refinada e animada](CRISTA.md) · [Prévia do estudo inicial](../../assets/brand/concept/index.html)

A [paleta Farol atlântico](../../paleta/README.md) foi aprovada a partir do [estudo de paleta](PALETA.md).

Os [Tostões](../../tostoes/README.md) adotam a moeda T01 do Quinas e conservam as animações de recompensa numa prévia com a Crista e a paleta Farol atlântico.

## Referência e direção

A interface junta uma vista ampla do escritório, avatares pequenos e painéis de detalhe. O estado aparece nas ações das personagens, na luz das salas e nos rótulos. A mudança entre dia e noite também afeta o ambiente.

Para o BitBuddies, a proposta é uma oficina de trabalho com luz quente, superfícies escuras em verde-petróleo e personagens que se distinguem pela silhueta. O mapa deve manter os percursos e os estados legíveis mesmo com vários agentes. Os detalhes de cada sessão cabem nos painéis. [Estudos do escritório](ESCRITORIO.md)

## Três propostas de logotipo

| Símbolo | Ideia | Aplicação |
| --- | --- | --- |
| [Crista](../../assets/brand/concept/crista.svg) | Cabeça do robô ocre reduzida a um contorno ascendente e a dois olhos recortados | Marca da aplicação, assinatura com o nome e sinalização dentro do escritório |
| [Vento](../../assets/brand/concept/vento.svg) | Duas superfícies inclinadas, assimétricas, formam um V aberto | Assinatura com uma leitura marítima mais abstrata |
| [Posto](../../assets/brand/concept/posto.svg) | Cantos de uma divisão vista de cima e uma luz no centro | Assinatura com uma leitura arquitetónica |

A proposta inicial é **Crista** pela ligação direta à mascote que o utilizador já aprovou. O símbolo usa uma grelha de 16 unidades. As três propostas partilham um [lettering próprio em minúsculas](../../assets/brand/concept/bitbuddies-lettering.svg). A prévia mostra a assinatura em duas escalas, incluindo um símbolo de 16 px nas barras de dia e noite.

## Paleta e tipografia do primeiro estudo

| Cor | Código | Papel sugerido |
| --- | --- | --- |
| Marfim | `#F5EDDD` | Fundo de dia |
| Grafite | `#192923` | Texto e símbolo |
| Petróleo | `#215754` | Ação e seleção de dia |
| Ocre | `#E0A33F` | Mascote e acentos |
| Noite | `#142725` | Fundo escuro |
| Menta | `#81C5AE` | Ação e seleção de noite |

O petróleo e a menta indicam seleção conforme o fundo. O ocre liga a assinatura à mascote e pode aparecer com o símbolo e rótulo de atenção. Os seis agentes mantêm as suas cores próprias. A interface usa uma sans-serif de sistema para leitura, com monoespaçada para tempos, códigos e valores que têm de alinhar. O trabalho de píxel fica visível nos símbolos e no cenário.

Verificar texto corrente e rótulos em fundos claros e escuros. A cor de estado tem sempre apoio num rótulo ou símbolo. [Contraste mínimo para texto](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html)

## Fontes do estudo

As três geometrias e o lettering foram construídos como SVG para esta proposta. A mascote vem do elenco aprovado. A prévia usa estes recursos locais e fontes de sistema.
