# `security/identity.mjur` — localização reservada

Este documento existe para **reservar** a localização e registrar a finalidade
do sistema de identidade dos projetos Bubble. Ele não define formato.

> **Status: RESERVADO — não implementado.**
> O formato oficial, os campos, a validação e o funcionamento do
> `identity.mjur` serão definidos separadamente, com o criador do projeto,
> **antes** de qualquer implementação. Nada neste documento antecipa esse
> formato.

## 1. Onde fica

```
security/
  identity.mjur      ← localização reservada do sistema de identidade
```

O caminho é fixo: `security/identity.mjur`. A pasta `security/` pertence ao
projeto Bubble e é classificada pelo compilador em
`src/bubble/compiler/project/layout.ts`.

## 2. Para que serve

O `identity.mjur` será o documento de **identidade, integridade e permissões**
de um projeto Bubble:

- **Identidade** — quem é o projeto e quem pode assiná-lo ou publicá-lo.
- **Integridade** — como o pacote gerado pelo compilador é verificado, de modo
  que um pacote alterado seja detectável.
- **Permissões** — o que o projeto declara que pode fazer quando o Executor
  existir (por exemplo, quais recursos do dispositivo ele acessa).

O manifesto do pacote já reserva o campo `permissions`, hoje sempre vazio
porque ainda não há como declará-las.

## 3. O que o compilador faz hoje

- Trata o arquivo como **conteúdo opaco**: não compila, não interpreta e não
  valida nada dentro dele.
- **Não** gera diagnóstico sobre o conteúdo, seja qual for.
- Registra o arquivo no manifesto do pacote em `structure.security`, junto com
  o restante do conteúdo reservado de `security/`.
- **Não** o inclui em `structure.assets`, porque ele não é um asset comum.

Ou seja: reservar a localização não muda o comportamento do build.

## 4. O que ainda não existe

- Nenhum formato de arquivo.
- Nenhum campo definido.
- Nenhuma criptografia, assinatura ou algoritmo escolhido.
- Nenhuma regra de validação.
- Nenhuma ligação entre o `identity.mjur` e as permissões do Executor.

Qualquer implementação futura precisa de uma decisão explícita e documentada
antes de tocar em código — inclusive antes de criar um exemplo de conteúdo.

## 5. Onde isso vai encostar quando for implementado

| Ponto | Arquivo |
| --- | --- |
| classificação do projeto | `src/bubble/compiler/project/layout.ts` |
| estágio `layout` do pipeline | `src/bubble/compiler/pipeline.ts` |
| manifesto do pacote (`permissions`) | `src/bubble/compiler/pipeline.ts` |
| diagnóstico próprio, se houver | `src/bubble/compiler/diagnostics.ts` e `src/i18n/locales/*` |
| documentação da linguagem | `docs/LANGUAGE.md` |
