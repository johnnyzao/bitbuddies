# BitBuddies Circuit · R09 «Proposta UI»

Prévia guardada a partir de `circuit-r09-ui-melhorada`. A [página](index.html) só precisa dos ficheiros desta pasta e de um servidor HTTP estático. Não precisa do backend, de contas, de acesso à Internet nem de um build do cliente. Pode ser servida a partir de uma cópia isolada da pasta. Continua fora do Circuit live e da galeria publicada.

A Rua das Forjas liga três escritórios a leste do Pátio das Bobinas. A partir dela abre o Entroncamento do Dínamo, com mais quatro. No fim de cada animação, o novo troço torna-se caminhável.

- `?view=crescimento` enquadra as duas áreas. Usa **Abrir rua** e depois **Abrir entroncamento**.
- `?view=crescimento&troco=entroncamento` começa com a rua já ligada. Junta `&theme=night` para rever a luz à noite.
- `?view=map` começa com o mapa afastado. **Ver encaixe** é opcional. Abrir um troço não move a câmara nem interrompe um percurso em curso.
- **Pausar**, **Rever**, a velocidade e a linha de tempo controlam só a expansão. Rever um troço concluído requer que o avatar e o percurso atual estejam fora dele.
- O sinal marca o encaixe, o piso avança e as fachadas aparecem por ordem. Cada simulação dura 1,5 s a 1×. As portas e os percursos abrem no fim. O minimapa mostra a construção e assinala a nova área por instantes.
- **Ambiente** continua a controlar a corrente, as gaivotas e os candeeiros. A expansão é local à prévia, não integra o jogo live.
- Na vista próxima, usa as setas ou WASD para andar, Shift para correr e clica no chão para escolher um destino. Usa **E** junto de uma porta, **0** para centrar no avatar e a roda ou **+/−** para ajustar o zoom. Na vista geral, o clique aproxima a câmara.

## Abrir no Chrome

Na raiz do repositório, serve só esta pasta.

```powershell
python -m http.server 5989 --bind 127.0.0.1 --directory identity/circuit/r09-proposta-ui
```

Com o servidor a correr, abre a [simulação de crescimento](http://127.0.0.1:5989/?view=crescimento) ou a [Rua-oficina](http://127.0.0.1:5989/?view=nucleo). Se moveres a pasta para fora do repositório, troca o argumento de `--directory` pelo novo caminho.

## Regenerar e verificar

Os ficheiros `motion.js` e `actors.js` são gerados a partir de fontes TypeScript desta pasta. O esbuild fixado no lockfile do repositório é usado só na geração. Depois de instalar as dependências de desenvolvimento com `npm ci`, executa na raiz do repositório.

```powershell
node identity/circuit/r09-proposta-ui/build.mjs
node identity/circuit/r09-proposta-ui/build.mjs --check
node --test identity/circuit/r09-proposta-ui/*.test.mjs
```

O build rejeita entradas fora da pasta e importações em tempo de execução. Os testes usam Node 22.18 ou mais recente para ler TypeScript diretamente. Não é preciso gerar as figuras ao regenerar o JavaScript. O atlas distribuído é uma cópia local de `identity/assets/agents/human-previews/cast.png`. Para o atualizar intencionalmente, segue a [receita original do atlas](../../assets/agents/human-previews/README.md) e copia o PNG para `assets/cast.png`.

[Créditos](credits.txt) · [Auditoria de proveniência](PROVENIENCIA.md)
