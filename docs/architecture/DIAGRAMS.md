# Arquitetura desenhada — AS-IS e TO-BE

A [VEN-05B](../modules/sales/VEN05B_PRINT_PDF.md#consulta-e-autorização) documenta o fluxo de impressão gerencial homologado no DEV.

## Vendas — exportação VEN-05A integrada pela PR #98

```mermaid
flowchart LR
  UI["Lançamentos — ações após filtros aplicados"] --> EXP["Exportação: período ou histórico autorizado"]
  EXP --> RPC["public.sales_export_page — cada página e conferência final"]
  RPC --> CORE["Core: perfil ativo + leitura + exportação por unidade"]
  CORE --> ENT["sales.entries ativos — privado"]
  ENT --> NAME["Core: somente nome atual do criador no lançamento autorizado"]
  CORE --> DASH["Exigir também sales.dashboard.read para ajustes"]
  DASH --> ADJ["sales.legacy_monthly_adjustments — privado"]
  RPC --> CHECK["Conjunto limitado + SHA-256 + totais numeric como texto"]
  CHECK --> EXACT["BigInt: ordem, contagens e centavos reconciliados"]
  EXACT --> XLSX["XLSX: Lançamentos / Ajustes mensais / Resumo"]
  XLSX --> FINAL["Revalidar autorização e token"]
  FINAL --> DOWNLOAD["Download no navegador"]
```

[Contrato, permissões e limites](../modules/sales/VEN05A_EXCEL_EXPORT.md) · [PR #98](https://github.com/The-Vonky/Gaucha-Gestao/pull/98).
Migrations VEN-05A aplicadas somente no notebook autorizado (03–04/11);
sem STAGING/PROD ou VEN-05B.

O fluxo de autorização de Vendas com catálogo de unidades vazio está no
[diagrama MEL-01](../history/modules/sales/VEN04B_MEL01_LOCAL_CLEANUP.md#correção-funcional-e-ciclo-das-fixtures).

**Baseline reconciliada:** `e0b6f5c`, em 25/11/2026. **Produção: NO-GO.**
**Autoridades:** [ADR-001](../decisions/ADR-001-modular-monolith.md), [ADR-002](../decisions/ADR-002-core-and-module-ownership.md), [ADR-004](../decisions/ADR-004-platform-stack.md), [ADR-005](../decisions/ADR-005-core-authorization.md), [ADR-008](../decisions/ADR-008-production-host-thinkstation-c30.md).
Diagramas lógicos, **não diagramas as-built de servidor em produção**. Linhas pontilhadas identificam relações opcionais, lógicas ou planejadas conforme o rótulo e a seção.

**Snapshots de STAGING:** o [AS-BUILT 22/10](../history/operations/C30_STAGING_AS_BUILT_20261022.md) documenta o estado **anterior** ao túnel público. Em **30/10/2026**, foi implantado o [Cloudflare Tunnel → Caddy HTTP loopback 4181 → Supabase](../operations/C30_STAGING_CLOUDFLARE_AS_BUILT_20261030.md), com URL HTTPS externa de testes. Essa topologia **AS-IS** é distinta da topologia **TO-BE de PROD** com Cloudflare Workers Static Assets/R2 desenhada neste arquivo. **PROD NO-GO**.

## 1. Contexto da plataforma

~~~mermaid
flowchart LR
  USER["Usuário autorizado"] --> UI["Gaúcha Gestão — Web"]
  ADMIN["Administrador autorizado"] --> UI
  UI --> AUTH["Supabase Auth"]
  UI --> DATA["Data API com RLS / RPCs"]
  UI --> FILE["Supabase Storage API"]
  DATA --> PG[("PostgreSQL / Core e domínios")]
  AUTH --> PG
  FILE --> PG
  LEGACY["Sistemas standalone"] -. "migração futura por módulo" .-> DATA
  OPS["Operador técnico"] -. "gates, backup, recuperação" .-> PG
~~~

O administrador inicial não pode ser criado por procedimento privilegiado não aprovado. A plataforma consome Auth, PostgREST e Storage; **a checagem de permissão na UI não é a barreira de acesso**.

## 2. Componentes implementados no repositório (AS-IS)

~~~mermaid
flowchart TB
  subgraph WEB["apps/web — React 19, TypeScript, Vite"]
    SHELL["App Shell + navegação"]
    AUTHUI["AuthProvider / sessão / my_access"]
    COREUI["Admin — usuários, permissões, papéis, unidades, setores, logs"]
    AUDITUI["Auditorias e relatórios"]
    PLANSUI["Planos de Ação"]
    ABCUI["Curva ABC — importação, revisões e analytics"]
    OTHER["Vendas, Salas, Comunicados e Relatos"]
    SHARED["shared — UI / utilidades"]
  end
  SHELL --> AUTHUI
  SHELL --> COREUI
  SHELL --> AUDITUI
  SHELL --> PLANSUI
  SHELL --> ABCUI
  SHELL --> OTHER
  OTHER --> API
  COREUI --> API["supabase-js"]
  AUDITUI --> API
  PLANSUI --> API
  ABCUI --> API
  AUTHUI --> API
  SHARED -. "cache e UI das evidências" .-> AUDITUI
  SHARED -. "cache e UI das evidências" .-> PLANSUI
  API --> KONG["Kong"]
  KONG -->|"Auth no perfil base"| AUTH["GoTrue"]
  KONG -->|"REST e GraphQL nos dois perfis"| REST["PostgREST — Data API"]
  KONG -->|"Storage no perfil base"| STORAGE["Storage API"]
  KONG -->|"Auth e Storage no perfil estrito"| ID["Core Identity — opt-in no DEV"]
  ID --> AUTH
  ID --> STORAGE
  ID -->|"Contratos SQL internos"| DB[("PostgreSQL 17 · grants, RLS e RPCs")]
  AUTH --> DB
  REST -->|"SQL · no perfil estrito, executa public.identity_pre_request()"| DB
  STORAGE --> DB
  STORAGE --> OBJ["Objetos: backend local em CI/lab"]
  STORAGE -->|"AP-03: render autenticado após RLS"| IMG["imgproxy: transformação sob demanda"]
  IMG -->|"leitura do original"| OBJ
~~~

No perfil estrito, o pre-request SQL avalia a admissão da sessão antes da operação. Grants, RLS e as regras das RPCs continuam aplicando a autorização de domínio. [Rotas do Kong](../../infra/local/config/kong.yml) · [Configuração do ingresso estrito](../../infra/local/config/kong-entrypoint.sh) · [Compose Identity](../../infra/local/compose.identity.yaml) · [Modelo de ameaças](THREAT_MODEL.md#1-ativos-e-limites-de-confiança).

O pipeline de aplicação usa Supabase CLI descartável. O pipeline de infraestrutura valida o Compose base de **db, kong, auth, rest, storage** e mantém um job de integração de Identity. A C30 tem topologia própria conforme seu AS-BUILT. [Mapa de Implementação](IMPLEMENTATION_MAP.md).

## 3. Infraestrutura prevista para produção (TO-BE, NÃO IMPLANTADA)

~~~mermaid
flowchart TB
  BROWSER["Navegador"] --> CF["Cloudflare DNS / WAF"]
  CF -. "assets" .-> WORKER["Workers Static Assets — frontend"]
  CF -. "API pública controlada" .-> TUNNEL["Cloudflare Tunnel"]
  TUNNEL -. "origem privada" .-> KONG["Kong — API gateway"]
  subgraph C30["Lenovo ThinkStation C30 — Ubuntu Server LTS bare metal (pendente de aceite)"]
    KONG -.-> GOTRUE["GoTrue / Auth"]
    KONG -.-> REST["PostgREST"]
    KONG -.-> STORE["Storage API"]
    GOTRUE -.-> PG[("PostgreSQL 17")]
    REST -.-> PG
    STORE -.-> PG
  end
  STORE -. "S3 compatível; configuração a homologar" .-> R2[("Cloudflare R2")]
  PG -. "base + WAL/PITR; ferramenta e destino pendentes" .-> BACKUP[("Backup independente / off-site")]
  R2 -. "cópia e recuperação a definir" .-> BACKUP
  CICD["GitHub Actions"] -. "validação; deploy controlado futuro" .-> C30
~~~

**Não interpretar este desenho como deploy, configuração de produção executável, teste de hardware, backup existente, HA ou capacidade aprovada.** O host substitui a HP ML350 histórica no ADR-004; a instalação do Ubuntu depende de inventário, preservação e aceite. Realtime/Supavisor/Studio não fazem parte do perfil mínimo de cinco serviços da validação ADR-006; qualquer ampliação exige necessidade concreta e decisão/documentação.

## 4. Dependências do monólito modular

~~~mermaid
flowchart LR
  SHELL["App Shell"] --> C["Core"]
  SHELL --> A["Audit"]
  SHELL --> P["Action Plans"]
  SHELL --> ABC["Curva ABC"]
  SHELL --> O["Vendas, Salas, Comunicados e Relatos"]
  O --> C
  O --> S
  A --> C
  P --> C
  ABC --> C
  ABC --> S
  A --> S["Shared"]
  P --> S
  C --> S
  FUT["Futuros módulos: ISO, Satisfação, Frota, P×R, Contratos"] -. "após gate de migração" .-> C
  A -. "contrato público explícito, sem ler internals" .-> P
~~~

A seta Audit → Planos representa **somente a integração pública autorizada** dos planos originados em auditorias, não dependência de arquivos internos ou leitura indiscriminada de tabelas. Core não referencia módulos de negócio. Agrupamento de menu não muda propriedade técnica.

## Curva ABC v1 — AS-IS, fronteira de confiança

~~~mermaid
flowchart LR
  XLSX["XLSX ERP"] --> PARSE["Parser browser: prévia e bloqueios"]
  PARSE --> UP["begin_source_upload"]
  UP --> OBJ["Storage privado abc-source-files"]
  OBJ --> CONF["confirm_source_upload: tamanho e MIME"]
  CONF --> PUB["publish_revision: valida payload + RLS + versão"]
  PUB --> DB[("abc: série / revisões / linhas")]
  PUB --> LOG[("core.system_audit_log")]
  DB --> REV["Consulta de revisão"]
  OBJ --> CHECK["Conferir com o arquivo no browser"]
  REV --> CHECK
  CHECK --> LOG
~~~

**Não confundir:** o SQL não reprocessa o XLSX original nem recalcula SHA-256 dos bytes físicos antes de publicar; a conferência de conteúdo é posterior pelo navegador. [Risco detalhado](THREAT_MODEL.md) e [guia ABC](../modules/abc/OPERATOR_GUIDE_V1.md).

## 5. Modelo lógico de identidade e escopo (resumo)

~~~mermaid
erDiagram
  AUTH_USERS ||--|| CORE_PROFILES : "id"
  CORE_PROFILES ||--o{ USER_ROLE_ASSIGNMENTS : "user"
  ROLES ||--o{ USER_ROLE_ASSIGNMENTS : "role"
  ROLES ||--o{ ROLE_PERMISSIONS : "possui"
  PERMISSIONS ||--o{ ROLE_PERMISSIONS : "incluida"
  UNITS ||--o{ UNIT_SECTORS : "tem"
  SECTORS ||--o{ UNIT_SECTORS : "atua_em"
  UNITS o|--o{ USER_ROLE_ASSIGNMENTS : "escopo_unit"
  SECTORS o|--o{ USER_ROLE_ASSIGNMENTS : "escopo_setor"
~~~

O escopo pode ser **global, unidade ou setor dentro de unidade**; não inferir que toda atribuição tem unidade/setor. Consulte [DATA_MODEL](DATA_MODEL.md) para o modelo formal, [AUTHORIZATION](AUTHORIZATION.md) para autorização e [migrations](../../supabase/migrations/) para DDL executável. Registros de Auditorias e Planos permanecem nos schemas de domínio, sem tabelas universais de anexos.

## 6. Trilha de entrega de módulos

~~~mermaid
flowchart LR
  INVENT["Inventário do legado"] --> RULES["Regras e paridade"]
  RULES --> CONTRACT["Contratos, dados, permissões"]
  CONTRACT --> BRIEF["Brief / decisão aprovada"]
  BRIEF --> IMPLEMENT["Implementação isolada"]
  IMPLEMENT --> SEC["Testes e RLS"]
  SEC --> RECON["Reconciliação de dados"]
  RECON --> ACCEPT["Aceite humano"]
  ACCEPT --> CUT["Cutover controlado"]
  CUT --> LEG["Legado preservado / rollback"]
~~~

Nenhum módulo futuro se torna aprovado só por constar do desenho. A ordem/estratégia são definidas pelo [roadmap canônico](../migration/MODULE_ROADMAP.md).

## Regra de atualização

Se mudar serviço, diagrama, propriedade de entidade, comunicação ou status da produção, revisar este arquivo **junto** de [STACK_INTEGRATION](STACK_INTEGRATION.md), dos ADRs afetados e do [Plano Diretor](../planning/PLANO_DIRETOR_2026.md).
