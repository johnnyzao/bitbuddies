# Como contribuir

Obrigado por querer contribuir com o BitBuddies! Relatos de bugs, ideias e melhorias são bem-vindos.

## Antes de começar

- Para bugs e ideias, procure nas [issues](https://github.com/johnnyzao/bitbuddies/issues) se o assunto já foi registrado.
- Para mudanças maiores ou que alterem o comportamento do BitBuddies, abra uma issue para conversar sobre a proposta antes de implementar.
- Prefira mudanças pequenas e focadas. Se a alteração muda o que aparece ou acontece no escritório, descreva esse comportamento no pull request.

## Preparar o ambiente

O backend usa Rust e Cargo. O frontend usa Node.js 22.12 ou mais recente e npm.

```sh
npm ci
cargo run --locked
```

Noutra consola, inicie o frontend de desenvolvimento.

```sh
npm run dev
```

O escritório de desenvolvimento fica em <http://127.0.0.1:5173> e encaminha a API para o backend na porta 4747.

## Textos e traduções

O BitBuddies segue o primeiro idioma do navegador que suporta. Se nenhum for suportado, abre em português de Portugal. A escolha manual em Definições › Idioma tem prioridade e fica guardada no navegador.

- Write English source strings in `tr()` and use numbered placeholders, for example `tr("Reading {0}", [file])`.
- Add equivalent entries to `shared/locales/pt-PT.json`, `es.json` and `fr.json`. Missing entries fall back to the English source.
- Run `npm run i18n:check` to check coverage and find obsolete keys.

## Verificar uma mudança

Usa um checkout Git para contribuir. O [arquivo de fontes](docs/SOURCE-ARCHIVE.md) permite compilar a aplicação, mas não inclui toda a suíte de regressão que corre na CI.

Antes de abrir o pull request, rode:

```sh
npm run typecheck
npm test
cargo test --locked --workspace
npm run build
```

Se a mudança alterar um plugin do Claude Code, valide também o plugin afetado:

```sh
claude plugin validate mod/bitbuddies
claude plugin test mod/bitbuddies
```

Use o caminho do plugin alterado (`mod/bitbuddies-permissions` ou `mod/bitbuddies-messages`) quando for o caso.

## Abrir um pull request

- Inclui no pull request um resumo da alteração, o resultado dos testes e a ligação à issue correspondente, quando existir.
- Se o resultado for visual, podes demonstrá-lo com uma captura ou um GIF. Usa `npm run demo` ou acrescenta `?mock=1` ao endereço para que só apareçam dados fictícios.
- Atualize a seção **Não lançado** do `CHANGELOG.md` quando a mudança trouxer algo visível para quem usa o BitBuddies.
- Alterações ao Circuit que mudem os dados partilhados devem identificar os novos campos e verificar os limites de acesso e privacidade.
- Não inclua dados pessoais, credenciais ou conteúdo privado de sessões em capturas, exemplos ou logs.

Se algo não estiver claro, pergunte na issue relacionada antes de seguir por uma direção que possa mudar o comportamento do projeto.
