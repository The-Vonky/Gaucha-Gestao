# VEN-05B — Impressão e PDF da Visão geral de Vendas

Homologada no DEV pessoal pelo mantenedor em 01/12/2026 no SHA `5e77c025891fb9f69bff55a25dd338262adcec2a`, com aceite definitivo e autorização explícita de merge na [PR #142](https://github.com/The-Vonky/Gaucha-Gestao/pull/142). A próxima etapa planejada é a VEN-06, de migração sintética e reconciliação.

Na primeira revisão no Firefox, o mantenedor avaliou o SHA `ffc2211e372f5447f94a819ddcff686d3aeaafd1` e definiu que a impressão deve reproduzir a Visão geral existente, com as séries visíveis e ocultas e as seções abertas ou recolhidas no momento da emissão. Esta decisão substitui a apresentação gerencial alternativa da primeira rodada.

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
  CLOSE --> PRINT["Imprimir a própria Visão geral em blocos paginados"]
  PRINT --> CLEAR["Limpar estado temporário e devolver foco"]
  DIRECT["Ctrl+P fora da emissão"] --> INFO["Instrução de uso"]
```

- A [VEN-03](VEN03_ANALYTICS.md) continua sendo a fonte do envelope. A aplicação consulta `sales_dashboard` com o token da sessão verificada e confere `core.my_access` antes e depois da RPC. No DEV com Identity, `/auth/v1/identity/me` confirma a sessão com o GoTrue e verifica sua admissão. O perfil padrão usa `auth.getUser`.
- A mesma leitura recém-autorizada precisa coincidir com os agregados principais e a parte diária já exibida. Quando os envelopes diferem, a tentativa termina com a orientação **Use Atualizar, confira os valores e tente imprimir novamente**. Alterações de sessão, grants, recorte, URL, séries ou seções durante a preparação invalidam a tentativa. A preparação pode ser cancelada, e o retorno atrasado fica impedido de iniciar a impressão.
- São elegíveis os grants de `sales.dashboard.read` globais ou unitários. Platform Administrator, Sales Manager e Sales Viewer seguem a [GG-04](../../architecture/AUTHORIZATION.md#perfis-institucionais-de-vendas--gg-04). Uma concessão exclusivamente setorial é insuficiente. O alcance da impressão é o do Dashboard autorizado, com as mesmas restrições de status histórico do acesso unitário. Lançamentos brutos, justificativas privadas e dados de perfil ficam fora da folha. As duas ações [Excel](VEN05A_EXCEL_EXPORT.md) continuam em Lançamentos.
- Ctrl+P e o menu do navegador mostram uma instrução fora da emissão preparada. A folha autorizada é limpa ao fechar ou cancelar, com salvaguarda para browsers sem evento de fechamento. A aplicação controla a preparação até a abertura da impressão. O navegador controla a prévia, as preferências e o arquivo já salvo.

## Apresentação e precisão

- A folha usa os próprios cards, gráficos SVG, ranking, tabelas e estilos Elo da Visão geral, na ordem da tela, em A4 paisagem com margens de 12 mm. A folha oculta navegação, comunicados externos, controles de ação e tooltips flutuantes. O redimensionamento de cards e gráficos ocorre na mídia de impressão e preserva a proporção dos SVGs.
- Cada bloco começa no início de uma nova folha e usa quantas páginas forem necessárias. O espaço restante na última página de cada bloco fica em branco por decisão gerencial. A contagem varia com o recorte, as seções abertas, a densidade e o motor de impressão. Em recortes sem movimento, os estados de indisponibilidade são os da tela.
- O ranking e as legendas podem continuar em outras folhas de seus respectivos blocos. Acima de quatro competências, o heatmap é impresso em faixas da mesma matriz, com os identificadores das unidades e os cabeçalhos de competência. As tabelas mantêm as colunas originais e repetem seus cabeçalhos nas continuações. O Resumo mensal e a Reconciliação reservam largura para descrições e valores. Os textos podem quebrar entre palavras, e cada montante é mantido inteiro, inclusive os dois valores na comparação.
- Na tela, Evolução mensal e Ranking de unidades ocupam linhas inteiras, nessa ordem. Na impressão, o gráfico fica na primeira folha de Desempenho das unidades. O ranking abre a folha seguinte e pode continuar até o fim do bloco. O Resumo mensal alterna o fundo das linhas do corpo na tela e no PDF.
- A paleta das unidades combina cores Elo com variações de matiz e luminosidade. Para o mesmo conjunto de unidades, as cores são estáveis entre barras, legenda, ranking, heatmap e impressão, inclusive ao ocultar séries. A legenda mantém identificação textual, destaque e estado visível ou oculto.
- Os três cards do Panorama Gaúcha abrem modais de explicação ao clicar ou usar Enter ou Espaço. Fechar ou pressionar Esc devolve o foco ao card. Os modais explicam as competências, referências, regras e limitações do recorte já carregado. O PDF mantém os cards e o estado da seção de precisão, com os modais ocultos.
- Uma série oculta continua oculta no gráfico impresso. Os totais e o heatmap preservam o recorte financeiro. Uma seção recolhida imprime o resumo que a identifica. Uma seção aberta imprime seu conteúdo. Rótulos de tooltip não são materializados como novas tabelas ou indicadores. Valores completos já presentes no resumo mensal, heatmap, ranking, reconciliação e seções abertas continuam disponíveis como texto selecionável.
- Valores, formatos monetários, centavos e reconciliação são os da interface e do contrato VEN-03. O limite autorizado continua sendo 100 unidades, 24 competências e 2.400 células na consulta. As fórmulas, a granularidade de Stone/PIX e os ajustes mensais continuam definidos no motor analítico.

| Bloco | Conteúdo da Visão geral |
| --- | --- |
| 1. Dashboard gerencial e Panorama Gaúcha | Título, descrição, contexto aplicado, avisos do recorte, quatro cards principais e Panorama Gaúcha. |
| 2. Desempenho das unidades | Título e descrição, evolução mensal e ranking de todas as unidades pertinentes. |
| 3. Composição mensal por unidade | Barras empilhadas, título, descrição, indicadores e legenda com as séries no estado escolhido. |
| 4. Comparativo por unidade | Título e descrição, heatmap em ordem de competência e Resumo mensal com comparações completas. |
| 5. Ritmo de vendas | Título e descrição, competência selecionada, foco diário, acumulado, referência e estimativa quando disponíveis. A tabela diária segue o estado aberto ou recolhido da tela. |
| 6. Indicadores complementares e composição Stone/PIX | Título e descrição, seis cards complementares e composição Stone × PIX com a leitura do recorte. |
| 7. Contexto da base e reconciliação | Metadados, limitações da base e reconciliação interna. A linha final reúne os totais e a identidade aritmética. |

## Aceite e validação

O aceite cobre a impressão da Visão geral pelo card de filtros, a retirada dos filtros avançados, o modal de preparação, os sete blocos e as oito folhas no cenário comum. Inclui Evolução e Ranking separados, paleta por unidade, modais do Panorama, zebrado do Resumo mensal, integridade das tabelas e paginação densa. No SHA homologado, os nove jobs passaram com 1.253 testes em 86 arquivos e zero achados no `npm audit` após corrigir `cross-spawn`, `react-router` e `react-router-dom`. [Fundação e integrações](https://github.com/The-Vonky/Gaucha-Gestao/actions/runs/46702439655) · [Infraestrutura e Identity](https://github.com/The-Vonky/Gaucha-Gestao/actions/runs/46702438775)

O agente revisou o diff, a CI e as evidências. A decisão cabe ao mantenedor único, sem segunda revisão humana independente. A impressão física fica sem comprovação. A ocorrência local de responsividade do botão de Relatos em Comunicados permanece separada. Ela foi reproduzida com o React Router anterior, e a suíte padrão de Comunicados passou na CI.

| Referência | Evidência |
| --- | --- |
| VEN-F19 / EQ-31 / VEN-D01 | Mesmos componentes e estado visual da Visão geral em A4 paisagem. Comparação de capturas com PDFs de dados sintéticos. |
| A2 / VEN-D12 | Tela e PDF coincidem em centavos. A impressão é recusada quando mudam totais ou dados diários. A suíte analítica existente continua confrontando o SQL. |
| A5 / GG-04 | Auth/Identity/PostgREST reais com perfis globais e unitários, unidade indevida, ausência de grant, perfil inativo e logout. Cobertura de revogação durante a preparação, concessão setorial, expiração simulada e corrida de URL na suíte aplicável. |
| A7 / VEN-D08 | Texto selecionável, SVG vetorial e separação dos blocos verificada página por página. Comparação das células exibidas com as extraídas na coluna correspondente do PDF, incluindo referência, dois valores comparados, status, último dia e identidade aritmética. As suítes de Excel conferem ambos os downloads. |
| A8 | Checks de código, documentação e banco no SHA registrado na PR. Chromium/Poppler e Firefox/WebDriver BiDi usam fixtures sintéticas. |

Com o Vite e o Compose do notebook ativos:

```sh
VEN05B_LOCAL_WEB=gaucha-gestao-local VEN05B_ARTIFACT_DIR=tmp/ven05b-refinamento node tests/integration/sales-print-browser.mjs
VEN05B_IDENTITY_ONLY=true node tests/integration/gg05b-identity.mjs gaucha-gestao-local
```

Para a [prova Firefox](../../../tests/integration/sales-print-firefox.mjs), abra o Firefox com perfil temporário e `--headless --no-remote --remote-debugging-port 9234`. Execute o script com as mesmas variáveis `VEN05B_LOCAL_WEB` e `VEN05B_ARTIFACT_DIR`. As suítes cobrem recortes Stone e Stone + PIX, ranking que continua, 100 unidades × 24 competências, série oculta, tabela diária aberta e recolhida, ausência de movimento e Ctrl+P fora da emissão. O job `action-plans-integration` publica PDFs e páginas renderizadas. A PR registra a versão de cada navegador, a contagem de folhas e os artefatos do SHA em revisão.

O WebDriver BiDi usa o motor real do Firefox. O diálogo nativo pode alterar escala, margens, cores, cabeçalhos e rodapés e, com isso, mudar as continuações. A revisão manual do diálogo e a impressão física têm aceites próprios. [Referência WebDriver BiDi](https://developer.mozilla.org/en-US/docs/Web/WebDriver/Reference/BiDi/Modules/browsingContext/print)

## Reversão

Para voltar ao código anterior no notebook, confira a árvore local e troque para a branch desejada. A reversão da integração é feita em PR de código. O banco e o catálogo de autorização dispensam reversão. PROD NO-GO.
