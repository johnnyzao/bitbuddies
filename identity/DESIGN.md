---
version: alpha
name: BitBuddies
description: Regras de design para o escritório de agentes em pixel art.
omitted:
  - spacing
  - rounded
  - components
colors:
  primary: "#A9E9E9"
  on-primary: "#151C1F"
  light:
    background: "#DCE8ED"
    surface: "#CFDEE5"
    field: "#F2FBFF"
    on-surface: "#151C1F"
    focus: "#34576A"
  dark:
    background: "#151C1F"
    surface: "#293843"
    field: "#25333D"
    on-surface: "#F2FBFF"
    focus: "{colors.primary}"
typography:
  title:
    fontFamily: Pixelify Sans
  label:
    fontFamily: Jersey 15
---

# BitBuddies · guia de design

## Overview

O BitBuddies é um escritório de agentes em pixel art. O mapa mostra quem está presente e o que acontece. Os painéis dão o detalhe sem tirar contexto ao escritório. A marca é a dupla de bits, com o 0 Gelo e o 1 INKEDJAPAN++, desenhados em grelhas próprias de 16 e 32 px.

Usa o elenco humano nas prévias atuais, incluindo as que ficam guardadas na galeria. Os seis robôs anteriores só fazem parte do [registo de design do elenco](docs/design/ELENCO-AGENTES.md).

Este guia resume o que aplicar hoje. A [galeria](index.html) mostra a identidade, o [registo de decisões](docs/design/IDENTIDADE-VISUAL.md#identidade-bitbuddies-aprovada) conserva as escolhas, e os ficheiros de origem abaixo fornecem os valores usados no cliente. Os valores YAML são uma seleção para consulta, não uma segunda fonte de tokens.

## Colors

Em **Dia e Noite**, usa os papéis da [paleta CSS BitBuddies](assets/brand/bitbuddies/palette.css). Gelo é a cor de ação, com texto INKEDJAPAN++. Fundo, superfície e campo têm papéis separados. O foco usa o valor do tema, que não é necessariamente o da ação. Para estados, junta à cor um rótulo ou símbolo com significado próprio.

**Farol atlântico** e **Crista** ficam como referências dos estudos anteriores. Se uma prévia as usar, aproveita a decisão que a prévia demonstra, sem copiar a sua paleta ou marca para um ecrã novo.

## Typography

**Pixelify Sans** é a fonte principal para títulos. **Jersey 15** é a secundária para rótulos curtos. Mantém a fonte de leitura do cliente em descrições e campos. No Centro de chats, as mensagens da pessoa e do agente usam Pixelify Sans a 15 px; o código, os campos e os estados mantêm as suas fontes. Reutiliza as [fontes locais](assets/brand/fonts/typography.css) e os papéis definidos em `bitbuddies-frontend/src/ui/typography.css`.

## Motion

Na marca, a rotação `01 → 10 → 01` tem 12 fotogramas e dura 3,12 s. Com movimento reduzido, usa a pose `01` fixa. Nos controlos e estados, parte da pose de repouso aprovada e mantém a função legível sem animação. [Fonte da marca](assets/brand/bitbuddies/design.json) · [Ícones e movimento](icones/README.md).

## Voice & Content Strategy

Usa «Dois bits, um beat.» em português e «From bits to buddies.» em inglês. Na interface, conserva os rótulos que distinguem atividade de um pedido de atenção. «A trabalhar», «À espera do comando» e «Precisa de uma resposta» descrevem situações diferentes. Os estados são definidos em `bitbuddies-frontend/src/ui/model.ts`.

## Components

Usa os [componentes da identidade](componentes/README.md) como catálogo e a implementação do cliente para confirmar o comportamento atual. Nos ícones de controlo, conserva a grelha nativa transparente de 16 × 16 px e usa ampliação inteira sem suavização.

Nas perguntas da ficha do agente, o prazo ocupa um distintivo compacto ao lado do título e a nota sobre a resposta usa toda a largura. O enunciado e as descrições usam a fonte de leitura. Os nomes das opções, incluindo «Outro», usam Jersey 15 a 21 px.

### Exemplo · Circuito de bits

| Decisão | Aplicação |
| --- | --- |
| Hierarquia | O Circuito de bits agrupa projetos, agentes e subagentes. O cabeçalho do projeto mostra o progresso de tarefas quando existem. Os subagentes ficam ligados à sessão principal, mesmo quando só um deles corresponde à pesquisa. |
| Estado e ação | A linha identifica o agente e o estado. Selecionar a linha abre o perfil da sessão. O terminal tem um atalho separado, com nome acessível. |
| Motor | Os filtros, as linhas de agente e de projeto e as etiquetas da planta reutilizam os [ícones aprovados dos motores](icones/index.html#motores). Não usam iniciais nem um selo de texto repetido. |
| Tema | Mantém a hierarquia em Dia e Noite. Usa os papéis BitBuddies de superfície, texto e foco. Confere a seleção e o estado sem depender só da cor. |
| Sem resultados | Distingue uma pesquisa sem correspondências de um escritório sem sessões. Dá acesso a limpar os filtros quando são eles que escondem os resultados. |

A [prévia histórica da Doca](escritorio/painel/index.html?vista=doca) mostra a composição com dados de demonstração e a paleta Farol atlântico. Para verificar o comportamento atual, usa o Circuito de bits do escritório ou consulta `sidebar.ts` e `rows.ts` em `bitbuddies-frontend/src/ui/`.

No mapa, mantém uma só etiqueta por agente. O `0` Gelo assinala a passagem do rato e o `01` completo a seleção. Conserva o nome, o distintivo da conta e os selos já presentes. [Experimentar a seleção, a passagem do rato e o Tostão `01`](selo-01/index.html).

Nos avisos dos agentes aplica a proposta **F · Balão por cima**, aprovada em 3 de dezembro de 2026. A etiqueta fica aos pés. O ícone salta sozinho em 150 ms. Depois de assentar, a frase abre entre os 170 e os 280 ms com a cauda ligada ao contorno visível do ícone. Com vizinhos próximos, a frase pode abrir para o lado. Se não couber perto do agente, conserva o ícone. O ícone e a frase de um pedido abrem o detalhe, sem decidir pelo utilizador, em Dia e em Noite.

## Do's and Don'ts

- Usa os tokens do tema e as fontes locais. Confere contraste, foco e leitura à escala em que a pessoa vai usar o controlo.
- Preserva rótulos e poses estáticas legíveis. Não uses cor ou animação como único indicador de estado.
- Reutiliza a hierarquia dos componentes aprovados. Não trates os recursos de um estudo ou os seus dados de demonstração como parte do cliente atual.

A estrutura inspira-se no post e na especificação aberta. [Post de Leo](https://x.com/double_burger_2/status/2127968732035354991) · [Especificação DESIGN.md](https://github.com/google-labs-code/design.md/blob/main/docs/spec.md).
