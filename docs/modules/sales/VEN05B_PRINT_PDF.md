# VEN-05B — Impressão e PDF do Dashboard gerencial de Vendas

Candidata para homologação no DEV pessoal. Baseline `f6673f53940ab8f42c1eba01ebd0c8e4dc086c6c` (PR #141). O merge exige revisão e aceite do mantenedor. VEN-06, VEN-07 e VEN-08 conservam os próprios critérios. PROD NO-GO.

## Uso

Na [Visão geral de Vendas](VEN04B_DASHBOARD_UI.md), use **Imprimir / PDF** depois de aplicar os filtros e escolher a competência diária. O diálogo nativo permite imprimir ou salvar como PDF. Use A4 em paisagem e escala padrão para a diagramação prevista. Os controles de papel, escala, margens e cabeçalhos próprios do navegador dependem do diálogo disponível.

O relatório reflete o período efetivo, o escopo Stone ou Stone + PIX, as unidades autorizadas, a competência diária e o foco aplicado na URL. O dia em foco é destacado no acumulado e na tabela, mantendo a série completa da competência. A competência implícita é fixada pela seleção exibida quando disponível. A indicação de foco inclui a janela base do Dashboard. Os rascunhos do formulário ficam na tela até a aplicação. A dica da ação e a legenda do relatório informam que séries ocultas no gráfico continuam incluídas no recorte financeiro.

O estado **Preparando impressão…** acompanha a consulta. Para a falta de movimento, o relatório indica a ausência de competências e mantém o contexto autorizado. Em caso de recusa, sessão indisponível ou falha de rede, o diálogo fica fechado. Atualize o Dashboard ou entre novamente de acordo com a mensagem. Outra tentativa parte da ação **Imprimir / PDF**.

## Consulta e autorização

```mermaid
flowchart LR
  UI["Imprimir / PDF no Dashboard"] --> S["Sessão e grants atuais"]
  S --> RPC["sales_dashboard com o recorte aplicado e a competência diária"]
  RPC --> AUTH["Banco: perfil ativo e sales.dashboard.read no escopo"]
  AUTH --> CHECK["Revalidar sessão, grants e recorte recebido"]
  CHECK --> PAGE["Montar HTML e SVG temporários"]
  PAGE --> PRINT["Diálogo nativo de impressão"]
  PRINT --> CLEAR["Fechar ou cancelar e remover o relatório"]
  DIRECT["Ctrl+P ou menu do navegador fora da emissão"] --> INFO["Instrução para iniciar pelo Dashboard"]
```

- A [VEN-03](VEN03_ANALYTICS.md) continua dona do envelope analítico. Uma leitura com o token da sessão verificada traz indicadores, séries, ajustes agregados e metadados no mesmo snapshot. O horário da resposta é exibido em `America/Sao_Paulo`.
- A aplicação verifica a sessão e `core.my_access` antes e depois da RPC. No DEV com Identity, `/auth/v1/identity/me` confirma a sessão junto ao GoTrue e verifica sua admissão. O perfil padrão usa `auth.getUser`. Após a última conferência, a aplicação verifica o recorte recebido e a sessão local antes de montar a folha. Filtro aplicado, foco, revisão, sessão ou grants que mudem durante a preparação invalidam a tentativa.
- A ação usa `sales.dashboard.read` global ou por unidade. Platform Administrator, Sales Manager e Sales Viewer seguem a composição [GG-04](../../architecture/AUTHORIZATION.md#perfis-institucionais-de-vendas--gg-04). Uma concessão somente setorial é insuficiente. Papel granular com leitura gerencial pode imprimir os agregados. A interface envia somente a RPC gerencial e preserva a visibilidade de unidades inativas e a indisponibilidade do status histórico no acesso unitário. Lançamentos brutos, motivos privados, identificadores técnicos e dados de perfil ficam fora do relatório. As duas ações de [Excel](VEN05A_EXCEL_EXPORT.md) seguem em Lançamentos.
- A folha é montada em memória, na própria página, com SVGs inline e CSS de impressão escopado à rota. O ciclo nativo remove a folha e restitui o foco também no cancelamento. Há limpeza por mudança de contexto e expiração da montagem temporária para navegadores que não sinalizem o fim. Ctrl+P e o menu, fora da emissão ativa, mostram uma instrução sem dados gerenciais.
- O navegador controla o diálogo e os arquivos emitidos. Uma página já capturada ou um PDF já salvo continua disponível ao destinatário. A revalidação cobre a preparação até a abertura da impressão. Alterações no servidor posteriores à última conferência podem ocorrer enquanto o navegador mantém sua prévia.

## Layout e integridade financeira

- A4 paisagem (297 × 210 mm), margens de 13 mm no topo, 14 mm nas laterais e 15 mm no rodapé. Marca Elo versionada, verde institucional e laranja de apoio. Paginação com cabeçalhos repetidos, número da folha e quebra entre linhas de tabela. A ordem de leitura começa pela visão executiva e pelo Panorama Gaúcha.
- Evolução, média mensal, ranking completo conforme a RPC, empilhadas e mapa de intensidade compõem a análise por unidade. O mapa tem blocos de até quatro competências e repete o contexto em continuação. Os gráficos usam marcações estáticas e as tabelas dão acesso aos valores completos, inclusive no limite de 100 unidades, 24 competências e 2.400 células. O limite da consulta é aquele da VEN-03.
- Resumo financeiro mensal, acumulado diário observado, referência anterior disponível e projeção válida mantêm suas bases. A referência pode preceder o período solicitado. As lacunas e os cortes são identificados. Ajustes mensais aparecem na reconciliação e ficam fora dos dias. A composição Stone/PIX inclui os dois métodos conforme o contrato. Valores nulos são apresentados como indisponíveis.
- O relatório formata as strings monetárias da RPC em BRL e conserva os centavos. A diferença de reconciliação vem do SQL, incluindo o consolidado do período. As conversões numéricas dos gráficos são geométricas. A reconciliação interna é uma conferência aritmética. A conciliação bancária tem validação própria.

## Aceite e evidências

| Referência | Evidência para revisão |
| --- | --- |
| VEN-F19 / EQ-31 / VEN-D01 | Impressão da visão gerencial, A4 paisagem, gráficos vetoriais, contexto e valores legíveis em tabelas paginadas. |
| A2 / VEN-D12 | Fixtures de R$ 0,01, R$ 0,10, totais grandes, referência fora da janela, lacunas, percentuais negativos ou indisponíveis e reconciliação. A suíte analítica existente confronta os centavos com o SQL. |
| A5 / GG-04 | Auth, Identity e PostgREST com administrador, Manager e Viewer, escopos global/unitário, unidade indevida, ausência de grant, logout e perfil inativo. A matriz SQL cobre a concessão setorial. O teste do navegador confere concessão alterada durante a preparação, sessão expirada simulada e resposta fora do recorte. |
| A7 / VEN-D08 | PDF com texto extraível, sem controles, com valores auxiliares e títulos repetidos. As suítes de Excel verificam os dois downloads em Lançamentos. |
| A8 | Checks de código e documentação, SQL analítico e de operações, Chromium/Poppler, regressão XLSX e integração Identity. Registre SHA e resultados na PR. |

A prova [Chromium/Poppler](../../../tests/integration/sales-print-browser.mjs) usa dados exclusivamente sintéticos, extrai o texto dos PDFs e verifica margens, rótulos, paginação, todas as 2.400 células e impressão sucessiva. A CI publica os resultados sintéticos pelo job `action-plans-integration`. A prova [Auth/Identity/PostgREST](../../../tests/integration/sales-print-identity.mjs) é chamada pelo job `identity-integration`. O smoke em navegador contra o DEV com Identity usa as fixtures transitórias desse ensaio.

No notebook, com o Vite e o Compose já ativos:

```sh
VEN05B_LOCAL_WEB=gaucha-gestao-local VEN05B_ARTIFACT_DIR=tmp/ven05b node tests/integration/sales-print-browser.mjs
VEN05B_IDENTITY_ONLY=true node tests/integration/gg05b-identity.mjs gaucha-gestao-local
```

A validação automatizada de impressão usa Chromium do Playwright e Poppler. Compatibilidade com outros navegadores, diálogo nativo interativo e impressão física aguardam evidência. A homologação do mantenedor deve conferir o relatório no localhost, incluindo cancelar, salvar e comparar o PDF com o recorte aplicado. Revisão independente adicional só pode ser registrada quando ocorrer.

## Reversão

No notebook, voltar à branch anterior por `git switch` após conferir o estado do checkout. Se a mudança já estiver integrada, reverter os commits VEN-05B em PR própria. O banco e o catálogo de autorização dispensam reversão, pois a alteração reside na apresentação web e nos testes.
