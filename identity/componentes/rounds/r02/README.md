# BitBuddies · Da procura ao resultado · R02

Referência aprovada de `V2-COMPONENTES-MOTION` para campos, selects nativos e carregamento na Central de Projetos. O filtro da Central usa o dropdown da R01, proveniente do componente comum do cliente. Esta cópia usa dados fictícios, sem API ou persistência.

O `index.html` também abre diretamente, sem servidor. Os assets são cópias da marca e das fontes aprovadas, com as licenças OFL incluídas.

## Experimentar

- Pesquisa por `mares` ou por `BB-042`. Limpa pela ação ou pelo Escape. O filtro de estado usa o menu R01, com navegação por teclado e uma opção indisponível. Resposta e latência continuam a demonstrar selects nativos.
- Valida `BB-42` e `BB-042` no campo Código. «Desativar campos» conserva os valores, sem permitir edição ou limpar filtros até reativar.
- Na bancada, escolhe Esqueleto ou Spinner, a mesma latência e um resultado. «Simular abertura» não dispõe de conteúdo prévio, enquanto «Atualizar lista» mantém resultados anteriores durante a espera. Vazio e falha são respostas distintas. «Tentar novamente» repete com sucesso de demonstração.
- A linha de tempo é independente da Central. Permite saltar para fases, parar, recuar e rever a 1×, 0,5× ou 0,25×. O seu tempo é para inspeção, não uma medida anunciada de progresso.

## Movimento e contratos

| Área | Regra desta prévia |
| --- | --- |
| Campo | Foco e erro mantêm contorno e texto. O acento leva 110 ms. O erro aparece junto do campo e não abana o formulário. |
| Select | Usar o elemento nativo. O acento do valor escolhido assenta em 135 ms. A lista aberta pertence ao navegador. |
| Carregamento | Sem indicador se a resposta chega antes de 120 ms. Após esse intervalo, brilho de 1250 ms ou spinner de 720 ms. A resposta corta o indicador sem esperar pelo fim do ciclo. A lista entra em 120 ms no espaço já reservado, com a mesma altura de cada linha. |

A preferência do Windows não altera o movimento. Os projetos anteriores mantêm-se legíveis durante a atualização e pedidos ultrapassados não substituem o estado atual. A fonte e os testes do modelo estão em `model.js` e `model.test.cjs` (`node --test model.test.cjs`).

A cópia autónoma `choice-motion.js` foi gerada de `bitbuddies-frontend/src/ui/component-motion.ts` no Node 24, removendo os `export` e transformando os tipos com `stripTypeScriptTypes(source, { mode: 'transform' })`. `choice-motion.css` conserva os estilos do componente do cliente. O código de produção é a referência de implementação.
