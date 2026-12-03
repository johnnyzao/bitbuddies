# Assets do BitBuddies

Os exportadores deste diretório reproduzem a arte aprovada a partir dos recursos do BitBuddies. Usam Python 3 e Pillow. Não recorrem a serviços de geração nem alteram o elenco, a paleta ou a galeria de identidade.

## Ilustração do escritório vazio do BitBuddies

A arte aprovada está guardada na grelha nativa de 480 × 270 px. O exportador amplia-a a 2× por vizinho mais próximo. [Arte nativa](bitbuddies/empty-office.png) · [Direção de arte e proveniência](../../identity/docs/design/ESCRITORIO.md#ilustração-do-escritório-vazio)

```sh
python3 -E scripts/assets/export-bitbuddies-empty-office.py
```

O comando escreve `bitbuddies-frontend/public/assets/illustrations/empty-office.png`. O manifesto público regista o mesmo caminho, as dimensões de 960 × 540 px e a escala 2. Usa `--out` para exportar para outro local.

## Capa do README

```sh
python3 -E scripts/assets/export-bitbuddies-readme-cover.py
```

O exportador compõe a ilustração estática e a animação «Turno da noite» em `docs/images/`. Usa `--out-dir` para exportar para outra pasta.

## Arquivo

O registo do gerador retirado foi guardado no arquivo privado de desenvolvimento. A variante arquivada da Crista continua disponível, e os exportadores atuais não usam a receita de redução antiga. [Crista arquivada](archive/logo-detailed.png)
