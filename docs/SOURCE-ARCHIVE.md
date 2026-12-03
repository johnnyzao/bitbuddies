# Arquivo de fontes do BitBuddies

Os arquivos de fontes produzidos pelo Git seguem `.gitattributes`. O arquivo inclui as fontes e os lockfiles de Rust e TypeScript, o Circuit, a galeria, os plugins e os recursos necessários aos builds. Inclui também os comandos de desenvolvimento, os exportadores atuais, os exemplos de configuração e os testes versionados.

## Arquivo e checkout

- **Testes de regressão.** As 38 suítes herdadas da base R27 foram retiradas do checkout e as respetivas exclusões saíram de `.gitattributes`. A cobertura usa agora provas próprias já distribuídas e novos testes, presentes tanto no checkout como no arquivo de fontes.
- **Provas distribuídas.** A cobertura inclui o transporte do escritório, as gravações compatíveis com o formato v1, a apresentação e as interações da interface, a simulação de pedidos, o elenco e o mundo do escritório. Os novos testes usam entradas sintéticas construídas para estes contratos. Os testes dos plugins instaláveis mantêm-se nos respetivos pacotes.
- **Arquivo privado.** As versões originais das suítes R27 e os avisos que as acompanham estão preservados num arquivo privado verificado localmente. Não fazem parte do checkout proposto nem do arquivo distribuível. O registo do gerador retirado foi preservado da mesma forma.
- **Ferramentas e exemplos.** Os exportadores atuais, os recursos que consomem e os exemplos de configuração mantêm-se no arquivo de fontes. As pastas `.runtime` com builds e provas locais não fazem parte do código-fonte.

## Créditos e avisos

O crédito a Márcio Junior e ao Habblaud regista a origem histórica do BitBuddies. A licença MIT dos contribuidores do BitBuddies acompanha a raiz, o frontend e o Circuit. As fontes, os plugins e os outros terceiros conservam os seus avisos próprios. As cópias históricas conservam os avisos com que foram arquivadas. [Avisos por artefacto](PROVENIENCIA.md)

## Gerar e verificar sem publicar

A partir de um checkout Git, cria um arquivo da revisão a verificar e compara todos os ficheiros com os objetos dessa revisão. O verificador aceita TAR, TAR comprimido e ZIP, recusa avisos excluídos e, com `--manifest`, lista todos os caminhos incluídos e excluídos e os SHA-256 do arquivo e dos ficheiros.

```sh
mkdir -p .runtime
git -c core.autocrlf=false archive --prefix=bitbuddies/ --output=.runtime/bitbuddies-source.tar.gz HEAD
python3 tools/verify-source-archive.py .runtime/bitbuddies-source.tar.gz \
  --manifest .runtime/bitbuddies-source-manifest.json
```

Usa `--ref` para indicar outra revisão e `--prefix` quando o arquivo tiver um prefixo diferente. Para verificar um arquivo histórico que contém o aviso Habblaud, usa também `--legacy-habblaud`. A CI verifica o arquivo de `HEAD` sem alterar a execução da suíte completa no checkout.

Para verificar as duas variantes Docker juntas, guarda as imagens com `docker image save` e passa o TAR a `tools/verify-release-images.py`. Indica as referências com `--runtime` e `--with-gallery` e o destino do relatório com `--manifest`. A verificação percorre todas as camadas, cruza os avisos Rust com o executável e o lockfile, e confirma que a camada adicional só acrescenta a galeria. Inspecionar apenas o contentor em execução não deteta ficheiros que tenham ficado numa camada anterior.

Para verificar as interações de reprodução e feed e a apresentação em desktop e telemóvel, compila o cliente com `npm run build:client` e executa `node tools/test-initial-office-browser.mjs` com o Chrome instalado. O ensaio usa dados sintéticos e interceta todos os pedidos, sem ligar à instância live.
