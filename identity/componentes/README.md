# Componentes partilhados do BitBuddies

## Referências aprovadas

Abrir a [biblioteca visual](rounds/index.html) para experimentar os controlos e superfícies aplicados no escritório.

| Referência | Famílias | Aplicação no cliente |
| --- | --- | --- |
| [R01](rounds/r01/index.html) | Barra de scroll, dropdown, botão e toggle. [Gestos e timing](rounds/r01/README.md). | Dropdown R01 (`ChoiceMenu`) na Central (Recentes/Todos), O Meu Dia, Timelapse, Sala de revisão (entrega e anexo) e Replay de sessão; barra de scroll, toggles `.ui-switch` e feedback de pressão com relevo inferior nos botões. A Doca da demonstração não é uma referência para a interface atual. |
| [R02](rounds/r02/index.html) | Campos de texto, selects nativos e espera. [Estados e timing](rounds/r02/README.md). | Campos de texto unificados (`.bb-field` em pesquisas, formulários, renomear sala, editor de personagem, permissões e compositores), carregamento na Central e selects nativos em campos de formulário do World. |
| [R03](rounds/r03/index.html) | Janelas modais, barra não-modal e caixa flutuante. [Contratos e timing](rounds/r03/README.md). | Moldura `.bb-popup` em O Meu Dia, Histórico de sessões, Central de Projetos, Definições, Ajuda e Reprodução do dia; caixa flutuante «Renomear sala» com campo R02. |
| [R04](rounds/r04/index.html) | Seletores segmentados, sliders e progresso real de tarefas. [Gestos e timing](rounds/r04/README.md). | Segmentados nas Definições, O Meu Dia, Timelapse e filtros da conversa. Sliders de volume e replay. Barras de tarefas de agentes e salas. |
| [Quotas](rounds/quotas/index.html) | Ícones compactos e cartões de consumo. [Notas](rounds/quotas/NOTAS.md). | Indicadores e cartões de quota do Codex, Claude Code e Antigravity em Dia e Noite. |
| [Arranque](rounds/arranque/index.html) | Ecrã de arranque Toque 01. [Notas](rounds/arranque/README.md). | Entrada no escritório com a marca 01, sem bloquear a interação após o primeiro estado. |

Um dropdown de contexto usa o componente R01. Um campo de formulário que escolhe um valor mantém o `select` nativo com o acabamento R02. A paleta atual é BitBuddies, com Dia e Noite e movimento sempre ativo. [Código partilhado](../../bitbuddies-frontend/src/ui/component-motion.ts) · [Estilos](../../bitbuddies-frontend/src/ui/component-motion.css) · [Moldura R03](../../bitbuddies-frontend/src/ui/popup-shell.ts).

**Caderno da Receção.** Usa a moldura R03 com a sua própria animação de entrada e saída, os botões e o interruptor R01 e a barra de scroll partilhada. A data e a edição de texto usam campos R02. Na abertura aprovada, um bilhete com três traços leva ao interior «Pronto a copiar», com os resultados por área e as ações recolhidas em «Rever».

**Centro de chats R2.** A referência aprovada adapta a composição do Centro de chats do Quinas ao escritório BitBuddies. A vista ampla ocupa a área livre do escritório, sem cobrir o Circuito de bits, a ficha do agente nem a Fita de bits. Uma só faixa reúne os retratos e os separadores das sessões, sem repetir o nome quando não há um título distinto. O monitor mostra atividade, equipa, quota da conta e tokens da sessão em secções separadas, sem estimar leituras em falta. A vista restaurada usa até 680 px e seletores R01 com os mesmos ícones dos cartões de subscrição. Os separadores animam a linha de seleção sem mudar de altura. Histórico, permissões, compositor e PTY conservam os seus contratos.

**Refinamento R3.** A janela compacta mantém a altura da ampla e centra-se na mesma área livre. O cabeçalho identifica os motores pelos pictogramas e nomes dos cartões de subscrição. O monitor reutiliza o medidor segmentado da conta e sai em 195 ms numa cópia inerte, sem atrasar o foco ou a conversa. O indicador de pensamento usa a pose de repouso Bits do seletor de esforço. O 01 fica fixo, com dois píxeis animados em CSS apenas na última linha de pensamento de uma sessão em direto e a trabalhar. O histórico é estático e o símbolo não indica o nível de esforço.
