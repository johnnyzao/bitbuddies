# Plugins do Claude Code do BitBuddies

O repositório é também um marketplace de plugins do Claude Code: `.claude-plugin/marketplace.json` (na raiz)
lista o marketplace `bitbuddies` com três plugins, um em cada pasta daqui: o mod `bitbuddies` (só observa),
`bitbuddies-permissions` (responder permissões pelo escritório) e `bitbuddies-messages` (mandar mensagens pelo
escritório). O `npm run mod:install` instala os três. As opções `--no-permissions` e `--no-messages` deixam o respetivo plugin de fora. Para instalações anteriores, o mesmo comando instala o ID inglês, mantém o estado de ativação e só depois retira o ID antigo.
As versões dos plugins são independentes da versão da aplicação. Para instalar a partir de Git,
atualizar os plugins ou migrar um catálogo local, consulte o [guia de distribuição](../docs/CLAUDE-CODE-PLUGINS.md).

O piloto de distribuição usa o **Claude Code 2.1.322**. Mods (hooks em TypeScript carregados pelo próprio
Claude Code) existem a partir da 2.1.287. Em versões anteriores, use os instaladores de sempre
(`npm run usage:install` e `npm run hooks:install`); mandar mensagens pelo escritório só existe com o mod. A
instalação está no README principal.

## `bitbuddies` — o mod

`bitbuddies/hooks/register.ts`, um módulo só, sem build. Liga cada sessão ao escritório sem ler a conversa:

- **Uso do plano (5h e semanal):** no início da sessão e a cada `session.measure` (depois de cada turno e quando
  um limite anda um ponto) lê `$.session.usage().rateLimits` e grava `~/.bitbuddies/usage/<conta>.json` (ou em
  `BITBUDDIES_USAGE_DIR`) no mesmo formato do tap de statusline, mais `"source": "mod"`. Substitui o
  `npm run usage:install`: o seu statusline fica intocado. A conta é a pasta de `CLAUDE_CONFIG_DIR` (o primeiro
  item) ou `~/.claude` (`~` é o `HOME`; no Windows sem ele, o `USERPROFILE`). Valores iguais gravados há menos de
  10 s não são regravados; falha ao gravar = silêncio.
- **"Precisa de você" embaixo do prompt:** a cada 5 s pergunta ao BitBuddies local
  (`GET http://127.0.0.1:<BITBUDDIES_PORT ou 4747>/api/mod/summary`) quem está esperando, já sem esta sessão e os
  subagentes dela, e mostra `🏢 Valentina precisa de você em loja-virtual` ou
  `🏢 2 precisam de você: Valentina (loja-virtual), Elias (app-mobile)` (até 3 nomes, depois "e mais N").
  Ninguém esperando ou BitBuddies fora do ar: a linha some; fora do ar, as perguntas passam a ser a cada 30 s até
  ele voltar. Só em sessões que desenham (no `claude -p` não pergunta nada).
- **`/bitbuddies`:** resumo do escritório inteiro, respondido pelo próprio mod (não chama o modelo, não gasta uso):

  ```
  BitBuddies 0.3.0 em http://localhost:4747
  7 agentes · 3 trabalhando · 2 precisam de você
  ✋ Valentina (loja-virtual): aprovar uma permissão · dá para responder pelo escritório
  ✋ Elias (app-mobile): responder no terminal
  ```

  Fora do ar: `O BitBuddies não respondeu em http://localhost:4747. Para subir: npm run docker:up na pasta do BitBuddies.`

### O que ele acessa

Saída de `claude plugin validate --strict mod/bitbuddies` (a análise estática que o Claude Code faz antes de
carregar o módulo; nada fora desta lista é chamado):

```
❯ ./register.ts hooks: session.start, session.measure, command.run{command=bitbuddies}
❯ ./register.ts answers its own command: command.run{command=bitbuddies}
❯ ./register.ts calls: $.clock.after (via askBitBuddies), $.clock.every (via schedule), $.clock.now (via writeUsage), $.command.register, $.env.get (via readEnv), $.fs.write (via writeUsage), $.http.fetch (via askBitBuddies), $.session.id (via poll), $.session.surfaces (via poll), $.session.usage, $.ui.status (via setStatus)
❯ ./register.ts env writes: nothing
❯ ./register.ts env reads: CLAUDE_CONFIG_DIR, BITBUDDIES_PORT, BITBUDDIES_USAGE_DIR, HOME, USERPROFILE
```

Em palavras: só observa (nenhum hook decide nada: não aprova ferramentas, não muda prompts, não lê mensagens),
grava um único arquivo (o de uso), fala só com `127.0.0.1` e lê cinco variáveis de ambiente. `$.clock.after` é o
prazo de 2 s de cada pergunta ao BitBuddies (`$.http.fetch` não aceita AbortSignal).

## `bitbuddies-permissions` — responder permissões pelo escritório

O plugin corre `bitbuddies-backend bitbuddies-claude-permission-hook`. O comando `bitbuddies-backend mod install`
configura `BITBUDDIES_INTEGRATION_BIN` no perfil para o Claude Code encontrar o executável. O hook
envia o pedido ao BitBuddies local e espera até cinco minutos. A porta e a espera são configuradas com
`BITBUDDIES_PORT` e `BITBUDDIES_PERMISSION_TIMEOUT`. Quando o escritório está indisponível, o pedido segue no terminal.

O mesmo comando corre no início de cada sessão (`SessionStart`). Se o escritório responder, ensina ao agente como mostrar
uma página web ao lado da conversa com `preview open`. Um executável anterior a esta versão ignora o evento.

`claude plugin validate --strict mod/bitbuddies-permissions`: `✔ Validation passed` (o validador também confere o
esquema do `hooks.json`).

## `bitbuddies-messages` — mensagens pelo escritório

`mod/bitbuddies-messages/hooks/register.ts`, um módulo só, sem build. Leva para a sessão o que você digita no escritório
(no painel do agente ou no terminal da tecla T), como se você tivesse digitado no terminal:

- **Presença e busca.** Uma sessão interativa envia `{session, account}` a `/api/mod/inbox` no servidor local, na porta `BITBUDDIES_PORT` ou 4747. A consulta a cada 2 s mantém visível o campo de mensagem do agente. Uma falha, incluindo 403 ou 404, alonga o intervalo para 30 s até a rota voltar a responder. `claude -p` não faz a consulta.
- **Turno do Claude Code.** `$.prompt.submit({ text, asUser: true })` envia o texto integral pela ordem da fila. O modelo recebe-o como uma mensagem sua, apesar de o registo assinalar a origem no plugin. Se já houver um turno aberto, a mensagem aguarda o próximo. A página apresenta o motivo quando um hook responde com `{drop}` ou ocorre uma exceção.
- **Recibo.** O plugin envia a `/api/mod/inbox/ack` a sessão e a lista de resultados com `id`, `ok` e, em caso de falha, `error`.
  O plugin aguarda até 2 s pelo lote em cada consulta. As mensagens que continuam em fila mantêm o estado pendente.
  As consultas seguintes renovam a presença de cada mensagem pendente e comunicam o resultado quando o Claude Code
  aceita ou recusa o prompt. Se o servidor estiver indisponível, o plugin volta a enviar a confirmação sem repetir o prompt.

Fica separado do mod `bitbuddies` de propósito: aquele só observa; este age, digitando na sessão em seu nome. Para
ficar sem ele: `npm run mod:install -- --no-messages` (um já instalado continua; para tirar:
`claude plugin uninstall bitbuddies-messages@bitbuddies`). O `npm run docker:up` atualiza o plugin de quem já o tem,
mas não o instala sozinho: numa conta com o mod e sem ele, só dá a dica de rodar o `npm run mod:install`.

### O que ele acessa

Saída de `claude plugin validate --strict mod/bitbuddies-messages`:

```
❯ ./register.ts hooks: session.start
❯ ./register.ts calls: $.clock.after (via waitAtMost), $.clock.every (via schedule), $.env.get (via readEnv), $.http.fetch (via postJson), $.prompt.submit (via submitOne), $.session.id (via round), $.session.surfaces (via round)
❯ ./register.ts env writes: nothing
❯ ./register.ts env reads: CLAUDE_CODE_ENTRYPOINT, CLAUDE_CONFIG_DIR, BITBUDDIES_PORT, HOME, USERPROFILE
```

Em palavras: um hook só (`session.start`, que liga o relógio das rodadas); a única ação na sessão é o
`$.prompt.submit` das mensagens; não lê a conversa, não grava arquivo nenhum, fala só com `127.0.0.1` e lê as
variáveis de ambiente (a conta sai do `CLAUDE_CONFIG_DIR`, como no mod). `$.clock.after` é o prazo de 2 s de cada
pedido ao BitBuddies e limita a espera pelo lote de prompts em cada consulta.

Porta: `BITBUDDIES_PORT` (padrão 4747). Precisa do Claude Code 2.1.287+ e de um BitBuddies com as mensagens ligadas: a
mesma trava do terminal e das permissões (porta presa ao `127.0.0.1` e cabeçalho Host local) e `BITBUDDIES_MESSAGES`
não desligado (`0`, `false`, `off` ou `no` desligam). Qualquer processo desta máquina que fale com o BitBuddies
consegue mandar uma mensagem às sessões com o plugin: por isso a trava local.

## Desenvolver

```bash
claude --plugin-dir mod/bitbuddies                     # carrega o mod numa sessão, sem instalar (recarrega ao salvar)
claude -p "/bitbuddies" --plugin-dir mod/bitbuddies      # testa o comando sem sessão interativa (não chama o modelo)
cd mod/bitbuddies && claude plugin test                # testes do mod (tests/*.test.ts), sem sessão, login nem rede
cd mod/bitbuddies-messages && claude plugin test      # idem para o plugin de mensagens
claude plugin validate --strict mod/bitbuddies         # análise estática + manifesto (idem para as outras pastas e .)
npx tsc -p mod/bitbuddies                              # tipos (depois de carregar o mod uma vez com --plugin-dir)
```

`claude plugin test` é o ponto de entrada dos testes que importam `claude-code/testing`. O Vitest e a verificação de tipos da aplicação não percorrem esta pasta. Os tipos em `.claude-plugin/types/` e o `tsconfig.json` de cada plugin são gerados localmente pelo Claude Code e não entram no Git.
