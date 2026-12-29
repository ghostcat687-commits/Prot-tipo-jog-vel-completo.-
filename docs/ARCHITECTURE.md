# Arquitetura — Bubble Studio e pacote `.bubble`

Este documento registra a arquitetura do projeto do ponto de vista do
**pacote**: o que é fonte, o que é derivado, onde cada pasta atua e o que ainda
não existe. Os rótulos seguem o manual (§3):

- **IMPLEMENTADO** — existe código funcional e documentação correspondente.
- **TESTADO** — existe teste reproduzível com resultado registrado.
- **PLANEJADO** — escolhido para uma etapa futura, sem implementação.
- **PROPOSTO** — ideia em discussão.

Regra do manual (§5): *não criar pastas vazias para fingir que um sistema
existe.* Uma pasta, arquivo ou botão vazio não prova implementação.

## 1. Fonte oficial e artefatos

O código-fonte `.bubble` é a fonte oficial do projeto. O compilador lê esse
código e produz um pacote versionado; **o JSON nunca substitui o fonte** e
nenhum artefato é usado para regenerar `.bubble`.

Pacote gerado (formato `bubble-package`, `formatVersion: 2`) — IMPLEMENTADO e
TESTADO em `src/bubble/compiler/compiler.test.ts`:

| Artefato | Conteúdo |
| --- | --- |
| `source/<caminho>.bubble` | cópia íntegra do código-fonte, byte a byte |
| `source-index.json` | `path`, `bytes` (UTF-8) e `sha256` de cada fonte |
| `ir/<módulo>.bubbleir.json` | IR tipada, derivada do fonte |
| `package/manifest.json` | `formatVersion`, `language`, `entry`, `sources[]`, `layout{}`, `modules[]`, `executor`, `permissions` |
| `package/legs/engine.html` | camada estrutural de execução e apresentação |
| `build-report.json` | estatísticas e contagem de diagnósticos |

Regras aplicadas pelo compilador:

- sem código válido não existe pacote (erros bloqueiam todos os artefatos);
- o hash é calculado sobre o texto UTF-8 exatamente como armazenado
  (`src/bubble/compiler/sha256.ts`, síncrono e sem dependência externa);
- `sources[]` no manifesto e `source-index.json` descrevem os mesmos arquivos;
- o resultado é determinístico para o mesmo conjunto de arquivos.

## 2. Layout oficial do projeto

Definido em `src/studio/layout.ts` (papéis, agrupamento e validação):

| Pasta | Papel | Estado |
| --- | --- | --- |
| `core/` | código-fonte Bubble | IMPLEMENTADO |
| `arms/` | dados e configurações declarativas em JSON | IMPLEMENTADO (JSON validado) |
| `legs/` | camada estrutural de execução e apresentação (`engine.html`) | IMPLEMENTADO (copiada para o pacote) |
| `security/` | identidade, integridade e permissões (MJUR) | RESERVADO — ver §4 |
| `assets/` | recursos do projeto | IMPLEMENTADO (dados declarativos) |
| `modules/` | módulos reutilizáveis em Bubble | IMPLEMENTADO (compilam como qualquer fonte) |
| `optimization_engine/` | sistemas reais de otimização | PLANEJADO — ver §5 |
| `shader_pipeline/` | fluxo real de shaders | PLANEJADO — ver §5 |

`validateLayout()` confere `core/` (com pelo menos um `.bubble`) e
`legs/engine.html` quando o projeto usa o layout oficial, e o compilador
publica o resultado como aviso `BUB503`. Projetos de arquivo único não são
avisados.

## 3. JSON é representação intermediária

`arms/` guarda dados e configurações (manual §30). O IR e o manifesto são
**derivados** do fonte Bubble. Nenhum deles contém lógica de programa: funções,
controle de fluxo, tipos e eventos vivem apenas em `.bubble`.

Consequência prática: editar o JSON não altera o programa; editar o `.bubble`
regenera o pacote.

## 4. Security / MJUR — RESERVADO

`security/` é a área reservada para identidade, integridade e permissões do
pacote (manual §32). O formato interno do `identity.mjur` **ainda não foi
definido com o criador** e, por isso:

- nenhum arquivo `identity.mjur` é criado pelo Studio;
- nenhum campo, chave, algoritmo ou regra de validação é inventado;
- a pasta existe no layout e o pacote a reconhece quando houver arquivos.

Quando a especificação MJUR for aprovada, ela define o formato e só então a
implementação (validação, assinatura, permissões) é adicionada.

## 5. `optimization_engine/` e `shader_pipeline/` — PLANEJADO

As duas pastas estão registradas no layout e no pacote, **sem arquivos**.
Nenhum placeholder é criado: elas recebem implementação real quando existir.

O que cada uma deve conter (manual §39):

- `optimization_engine/`: culling, batching, instancing, LOD, streaming, cache,
  pooling, perfilamento e seleção de qualidade.
- `shader_pipeline/`: carregamento, compilação, validação, variantes, cache,
  uniforms, diagnósticos e compatibilidade entre backends.

## 6. Bubble Executor — NÃO IMPLEMENTADO

O Executor é o ambiente que abre e executa pacotes `.bubble` (manual §33).
Contrato previsto, que a integração deve cumprir:

1. localizar e validar o pacote (`manifest.json`, `formatVersion`, `entry`);
2. conferir integridade com `sources[]`/`source-index.json` antes de executar;
3. verificar compatibilidade (`executor.minVersion`) e permissões;
4. carregar a IR e o runtime;
5. disparar o ciclo de vida `start` → `update` → `draw` → `stop`;
6. integrar o Omni 3D quando houver conteúdo 3D;
7. administrar recursos e erros.

O compilador apenas **valida** a declaração dos eventos; nada é executado hoje.
O Studio não executa código Bubble.

## 7. Omni 3D — NÃO IMPLEMENTADO

O Omni 3D é o motor gráfico próprio do ecossistema (manual §34): backend WebGL 2
com preparação para WebGPU, cenas, câmeras, geometrias, materiais, texturas,
luzes, shaders, fila de renderização e profiling.

**A prévia 3D atual do Studio não é o Omni 3D.** Ela é um adaptador temporário
do Studio: `src/three/` usa three.js para desenhar uma cena de demonstração e
medir desempenho no dispositivo. Ela não lê a IR, não executa eventos Bubble e
não usa `legs/engine.html`.

Integração prevista: o Executor carrega `legs/engine.html`, encontra a área de
renderização reservada e delega ao Omni 3D, que consome `shader_pipeline/` e
`optimization_engine/`.

## 8. Medição de FPS

FPS é frames por segundo; frame time é o tempo de produção de um frame
(60 FPS ≈ 16,67 ms; 90 FPS ≈ 11,11 ms; 120 FPS ≈ 8,33 ms — manual §38). Um
número de FPS só significa algo acompanhado de resolução, cena, duração e
estabilidade.

### Método

1. abrir o Studio com a prévia ativa e aguardar a cena carregar;
2. registrar resolução do canvas (CSS e buffer), `devicePixelRatio`, qualidade
   e a carga da cena (draw calls, triângulos, objetos);
3. amostrar as métricas do motor a cada 500 ms por 20 s;
4. reportar mínimo, máximo, média e desvio padrão da série.

### Medição registrada (2026-11-20, preview do Studio)

| Parâmetro | Valor |
| --- | --- |
| Viewport | 1280 × 800 |
| Canvas | 378 × 384 px CSS, buffer 378 × 384, `devicePixelRatio` 1 |
| Qualidade | média (sombra 1024) |
| Cena | piso grid 28 × 28, 6 cubos 1,2³ animados, icosaedro com shader, 4 luzes |
| Carga | 8 draw calls, 394 triângulos, 12 objetos |
| Duração | 20 s, 40 amostras |
| Resultado | mín 60 · máx 60 · média 60 · desvio padrão 0 |

Leitura honesta: a série é constante porque o laço é limitado pelo **vsync de
60 Hz** do navegador. Isso prova estabilidade, **não** folga de desempenho.
**Não há evidência de 90 FPS** — nem no repositório, nem nesta medição. Para
sustentar 90 FPS é necessário medir em dispositivo com tela de 90/120 Hz,
registrando resolução, cena e duração do mesmo jeito.
