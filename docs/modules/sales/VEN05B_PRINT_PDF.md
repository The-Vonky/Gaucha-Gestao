# VEN-05B — Impressão e PDF da Visão geral de Vendas

Candidata à nova homologação no DEV pessoal pela [PR #142](https://github.com/The-Vonky/Gaucha-Gestao/pull/142). A revisão manual do mantenedor no Firefox avaliou o SHA `ffc2211e372f5447f94a819ddcff686d3aeaafd1` e definiu que a impressão deve reproduzir a Visão geral existente, com as séries visíveis e ocultas e as seções abertas ou recolhidas no momento da emissão. Esta decisão substitui a apresentação gerencial alternativa da primeira rodada.

## Uso

Use **Imprimir / PDF** na segunda linha do card de filtros. A opção **Ir para lançamentos** continua no cabeçalho. A impressão usa os filtros aplicados e a competência do gráfico diário. O período, a unidade, Stone ou Stone + PIX e o foco por unidade, competência ou dia permanecem na URL. O card deixou de ter **Filtros avançados**. O seletor do gráfico continua sendo a interface para mudar a competência diária. Links diretos válidos, validações, autorizações, histórico de navegação e limites da consulta continuam previstos na [VEN-04B](VEN04B_DASHBOARD_UI.md).

Durante a preparação, o modal institucional **Preparando impressão…** usa o componente compartilhado de Comunicados. Feche o modal ou pressione Esc para cancelar. Se a conexão ficar pendente por 45 segundos, o modal fecha e permite nova tentativa. O modal é removido antes do diálogo nativo e a ação volta a receber foco ao sair do fluxo.

Escolha A4 paisagem e o formato **Original** no Firefox. Em **Mais configurações**, desmarque **Imprimir cabeçalhos e rodapés** para retirar endereço, data e numeração do navegador. Ative **Imprimir planos de fundo** para conservar as cores do Dashboard. Essas preferências pertencem ao diálogo do Firefox. [Ajuda do Firefox](https://support.mozilla.org/pt-BR/kb/como-imprimir-paginas-web-no-firefox)

## Consulta e autorização

```mermaid
flowchart LR
  UI["Imprimir / PDF no card de filtros"] --> BUSY["Modal de preparação"]
  BUSY --> S["Conferir sessão e grants"]
  S --> RPC["sales_dashboard com o recorte e a competência aplicados"]
  RPC --> CHECK["Revalidar acesso e conferir os dados exibidos"]
  CHECK -->|"Dados ou estado diferentes"| RETRY["Interromper e orientar nova tentativa"]
  CHECK -->|"Leitura coincide com a tela"| CLOSE["Fechar modal e preparar CSS de impressão"]
  CLOSE --> PRINT["Imprimir a própria Visão geral"]
  PRINT --> CLEAR["Limpar estado temporário e devolver foco"]
  DIRECT["Ctrl+P fora da emissão"] --> INFO["Instrução de uso"]
```

- A [VEN-03](VEN03_ANALYTICS.md) continua sendo a fonte do envelope. A aplicação consulta `sales_dashboard` com o token da sessão verificada e confere `core.my_access` antes e depois da RPC. No DEV com Identity, `/auth/v1/identity/me` confirma a sessão com o GoTrue e verifica sua admissão. O perfil padrão usa `auth.getUser`.
- A mesma leitura recém-autorizada precisa coincidir com os agregados principais e a parte diária já exibida. Quando os envelopes diferem, a tentativa termina com a orientação **Use Atualizar, confira os valores e tente imprimir novamente**. Alterações de sessão, grants, recorte, URL, séries ou seções durante a preparação invalidam a tentativa. A preparação pode ser cancelada, e o retorno atrasado fica impedido de iniciar a impressão.
- São elegíveis os grants de `sales.dashboard.read` globais ou unitários. Platform Administrator, Sales Manager e Sales Viewer seguem a [GG-04](../../architecture/AUTHORIZATION.md#perfis-institucionais-de-vendas--gg-04). Uma concessão exclusivamente setorial é insuficiente. O alcance da impressão é o do Dashboard autorizado, com as mesmas restrições de status histórico do acesso unitário. Lançamentos brutos, justificativas privadas e dados de perfil ficam fora da folha. As duas ações [Excel](VEN05A_EXCEL_EXPORT.md) continuam em Lançamentos.
- Ctrl+P e o menu do navegador mostram uma instrução fora da emissão preparada. A folha autorizada é limpa ao fechar ou cancelar, com salvaguarda para browsers sem evento de fechamento. A aplicação controla a preparação até a abertura da impressão. O navegador controla a prévia, as preferências e o arquivo já salvo.

## Apresentação e precisão

- A folha usa os próprios cards, gráficos SVG, ranking, tabelas e estilos Elo da Visão geral, na ordem da tela. A4 paisagem com margens de 12 mm. A folha oculta a navegação, os comunicados externos, os controles de ação e os tooltips flutuantes. O valor selecionado no gráfico diário, as legendas e o conteúdo dentro dos controles analíticos continuam legíveis.
- As listas de ranking e legendas são impressas ao longo da extensão vertical. O heatmap com mais de quatro competências continua horizontalmente em faixas da mesma tabela, com as competências e nomes de unidades repetidos como cabeçalhos e identificadores das linhas. Tabelas continuam verticalmente com cabeçalhos repetidos. Gráficos se ajustam proporcionalmente à largura do papel.
- Uma série oculta continua oculta no gráfico impresso. Os totais e o heatmap preservam o recorte financeiro. Uma seção recolhida imprime o resumo que a identifica. Uma seção aberta imprime seu conteúdo. Rótulos de tooltip não são materializados como novas tabelas ou indicadores. Valores completos já presentes no resumo mensal, heatmap, ranking, reconciliação e seções abertas continuam disponíveis como texto selecionável.
- Valores, formatos monetários, centavos e reconciliação são os da interface e do contrato VEN-03. O limite autorizado continua sendo 100 unidades, 24 competências e 2.400 células na consulta. As fórmulas, a granularidade de Stone/PIX e os ajustes mensais continuam definidos no motor analítico.

## Aceite e validação

| Referência | Evidência |
| --- | --- |
| VEN-F19 / EQ-31 / VEN-D01 | Mesmos componentes e estado visual da Visão geral em A4 paisagem. Comparação de capturas com PDFs de dados sintéticos. |
| A2 / VEN-D12 | Tela e PDF coincidem em centavos. A impressão é recusada quando mudam totais ou dados diários. A suíte analítica existente continua confrontando o SQL. |
| A5 / GG-04 | Auth/Identity/PostgREST reais com perfis globais e unitários, unidade indevida, ausência de grant, perfil inativo e logout. Cobertura de revogação durante a preparação, concessão setorial, expiração simulada e corrida de URL na suíte aplicável. |
| A7 / VEN-D08 | Texto selecionável, SVG vetorial, ordem, conteúdo selecionado e contexto na folha. As suítes de Excel conferem ambos os downloads. |
| A8 | Checks de código, documentação e banco no SHA registrado na PR. Chromium/Poppler e Firefox/WebDriver BiDi usam fixtures sintéticas. |

Com o Vite e o Compose do notebook ativos:

```sh
VEN05B_LOCAL_WEB=gaucha-gestao-local VEN05B_ARTIFACT_DIR=tmp/ven05b-refinamento node tests/integration/sales-print-browser.mjs
VEN05B_IDENTITY_ONLY=true node tests/integration/gg05b-identity.mjs gaucha-gestao-local
```

Para a [prova Firefox](../../../tests/integration/sales-print-firefox.mjs), abra o Firefox com perfil temporário e `--headless --no-remote --remote-debugging-port 9234`. Execute o script com as mesmas variáveis `VEN05B_LOCAL_WEB` e `VEN05B_ARTIFACT_DIR`. Use também `VEN05B_FIREFOX_DENSE=true` no caso de 100 unidades e 24 competências. O WebDriver BiDi gera PDF pelo motor real do Firefox. A operação manual do diálogo nativo e a impressão física têm aceites próprios. As evidências e versões verificadas estão na PR. [Referência WebDriver BiDi](https://developer.mozilla.org/en-US/docs/Web/WebDriver/Reference/BiDi/Modules/browsingContext/print)

## Reversão

Para voltar ao código anterior no notebook, confira a árvore local e troque para a branch desejada. Após eventual integração, a reversão pode ser feita em PR de código. O banco e o catálogo de autorização dispensam reversão. A PR continua em rascunho até nova homologação e aceite explícito. PROD NO-GO.
