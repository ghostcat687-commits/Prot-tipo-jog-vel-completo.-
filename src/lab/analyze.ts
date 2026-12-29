/**
 * BUBBLE PERFORMANCE LAB — análise estática do código Bubble.
 *
 * O que este módulo faz (e o que NÃO faz):
 *  - conta linhas úteis (fora comentários e linhas vazias);
 *  - aponta operações estruturalmente custosas: laços aninhados, chamadas e
 *    alocações dentro de laços, sqrt/len/divisão repetidos, concatenação de
 *    texto em laço, literais muito grandes, funções muito longas;
 *  - NÃO converte linha de código em FPS e NÃO estima ganho: qualquer número
 *    de desempenho vem do benchmark medido (`game/runtime.ts`).
 *
 * A análise lê o texto `.bubble` (não a IR) para poder apontar arquivo e linha.
 */

export type FindingSeverity = 'warning' | 'info';

export interface AnalysisFinding {
  /** Chave de tradução: `lab.finding.<key>`. */
  key: string;
  severity: FindingSeverity;
  file: string;
  line: number;
  params: Record<string, string | number>;
}

export interface AnalysisMetrics {
  files: number;
  totalLines: number;
  /** Linhas com código (fora de comentários e linhas vazias). */
  codeLines: number;
  commentLines: number;
  functions: number;
  loops: number;
  maxLoopDepth: number;
  allocations: number;
  calls: number;
}

export interface AnalysisResult {
  metrics: AnalysisMetrics;
  findings: AnalysisFinding[];
}

const KEYWORDS = new Set([
  'fn',
  'let',
  'const',
  'if',
  'else',
  'while',
  'for',
  'in',
  'return',
  'break',
  'continue',
  'on',
  'module',
  'use',
  'struct',
  'and',
  'or',
  'not',
  'true',
  'false',
]);

const NATIVE_CALLS = new Set(['print', 'sqrt', 'abs', 'floor', 'min', 'max', 'clamp', 'len', 'vec3']);

const MAX_FUNCTION_LINES = 60;
const MAX_LITERAL_ITEMS = 40;

interface Stripped {
  /** Código sem comentários, com textos preservados (para nomes de chamada). */
  code: string;
  /** Código sem comentários e sem textos (para símbolos e estruturas). */
  plain: string;
}

function strip(line: string, block: { open: boolean }): Stripped {
  let code = '';
  let plain = '';
  let index = 0;
  let inString = false;

  while (index < line.length) {
    const char = line[index];
    const next = line[index + 1];

    if (block.open) {
      if (char === '*' && next === '/') {
        block.open = false;
        index += 2;
        continue;
      }
      index += 1;
      continue;
    }

    if (inString) {
      code += char;
      if (char === '\\') {
        code += next ?? '';
        index += 2;
        continue;
      }
      if (char === '"') inString = false;
      index += 1;
      continue;
    }

    if (char === '"') {
      inString = true;
      code += char;
      index += 1;
      continue;
    }
    if (char === '/' && next === '/') break;
    if (char === '/' && next === '*') {
      block.open = true;
      index += 2;
      continue;
    }

    code += char;
    plain += char;
    index += 1;
  }

  return { code, plain };
}

function callNames(code: string): string[] {
  const names: string[] = [];
  const pattern = /([A-Za-z_][A-Za-z0-9_]*)\s*\(/g;
  let match = pattern.exec(code);
  while (match) {
    const name = match[1];
    if (!KEYWORDS.has(name)) names.push(name);
    match = pattern.exec(code);
  }
  return names;
}

export function analyzeProject(files: { path: string; content: string }[]): AnalysisResult {
  const metrics: AnalysisMetrics = {
    files: 0,
    totalLines: 0,
    codeLines: 0,
    commentLines: 0,
    functions: 0,
    loops: 0,
    maxLoopDepth: 0,
    allocations: 0,
    calls: 0,
  };
  const findings: AnalysisFinding[] = [];

  for (const file of files) {
    if (!file.path.endsWith('.bubble')) continue;
    metrics.files += 1;

    const lines = file.content.split('\n');
    const block = { open: false };
    let depth = 0;
    const loopDepths: number[] = [];
    const functionStack: { name: string; startLine: number; bodyDepth: number }[] = [];
    let literal: { items: number; startLine: number } | null = null;

    lines.forEach((rawLine, index) => {
      const lineNumber = index + 1;
      const { code, plain } = strip(rawLine, block);
      const trimmed = plain.trim();
      metrics.totalLines += 1;

      if (trimmed.length === 0) {
        if (code.trim().length === 0 && rawLine.trim().length > 0) metrics.commentLines += 1;
        return;
      }
      metrics.codeLines += 1;

      const insideLoop = loopDepths.length > 0;

      // ---------------------------------------------------------- laços
      if (/^(while|for)\b/.test(trimmed)) {
        metrics.loops += 1;
        const nesting = loopDepths.length;
        if (nesting > 0) {
          findings.push({
            key: 'nested-loops',
            severity: 'warning',
            file: file.path,
            line: lineNumber,
            params: { file: file.path, line: lineNumber, depth: nesting + 1 },
          });
        }
        loopDepths.push(depth + 1);
        metrics.maxLoopDepth = Math.max(metrics.maxLoopDepth, loopDepths.length);
      }

      // ---------------------------------------------------------- funções
      if (/^fn\s/.test(trimmed)) {
        const name = /^fn\s+([A-Za-z_][A-Za-z0-9_]*)/.exec(trimmed)?.[1] ?? '?';
        metrics.functions += 1;
        functionStack.push({ name, startLine: lineNumber, bodyDepth: depth + 1 });
      }

      // ---------------------------------------------------------- alocações
      const allocation = /(?:=|\(|,|return|\bin)\s*\[/.test(plain);
      if (allocation) {
        metrics.allocations += 1;
        if (insideLoop) {
          findings.push({
            key: 'allocation-in-loop',
            severity: 'warning',
            file: file.path,
            line: lineNumber,
            params: { file: file.path, line: lineNumber },
          });
        }
        if (!literal) literal = { items: 1, startLine: lineNumber };
      }
      if (literal) {
        literal.items += (plain.match(/,/g) ?? []).length;
        if (plain.includes(']')) {
          if (literal.items > MAX_LITERAL_ITEMS) {
            findings.push({
              key: 'large-literal',
              severity: 'info',
              file: file.path,
              line: literal.startLine,
              params: { file: file.path, line: literal.startLine, count: literal.items },
            });
          }
          literal = null;
        }
      }

      // ---------------------------------------------------------- operações
      const names = callNames(code);
      metrics.calls += names.length;
      if (insideLoop) {
        const userCall = names.find((name) => !NATIVE_CALLS.has(name));
        if (userCall) {
          findings.push({
            key: 'call-in-loop',
            severity: 'warning',
            file: file.path,
            line: lineNumber,
            params: { file: file.path, line: lineNumber, name: userCall },
          });
        }
        if (names.includes('sqrt')) {
          findings.push({
            key: 'sqrt-in-loop',
            severity: 'warning',
            file: file.path,
            line: lineNumber,
            params: { file: file.path, line: lineNumber },
          });
        }
        if (names.includes('len')) {
          findings.push({
            key: 'len-in-loop',
            severity: 'info',
            file: file.path,
            line: lineNumber,
            params: { file: file.path, line: lineNumber },
          });
        }
        if (/(?<![/*])\/(?![/*])/.test(plain)) {
          findings.push({
            key: 'divide-in-loop',
            severity: 'info',
            file: file.path,
            line: lineNumber,
            params: { file: file.path, line: lineNumber },
          });
        }
        if (/"\s*\+|\+\s*"/.test(code)) {
          findings.push({
            key: 'string-in-loop',
            severity: 'warning',
            file: file.path,
            line: lineNumber,
            params: { file: file.path, line: lineNumber },
          });
        }
      }

      // ---------------------------------------------------------- chaves
      for (const char of plain) {
        if (char === '{') depth += 1;
        else if (char === '}') depth -= 1;
      }
      while (loopDepths.length > 0 && loopDepths[loopDepths.length - 1] > depth) loopDepths.pop();
      while (functionStack.length > 0 && functionStack[functionStack.length - 1].bodyDepth > depth) {
        const closed = functionStack.pop();
        if (!closed) break;
        const length = lineNumber - closed.startLine + 1;
        if (length > MAX_FUNCTION_LINES) {
          findings.push({
            key: 'long-function',
            severity: 'info',
            file: file.path,
            line: closed.startLine,
            params: { file: file.path, line: closed.startLine, name: closed.name, lines: length },
          });
        }
      }
    });
  }

  // Laços aninhados repetidos no mesmo lugar não ajudam: mantém um por linha.
  const seen = new Set<string>();
  const unique = findings.filter((finding) => {
    const key = `${finding.key}:${finding.file}:${finding.line}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  return { metrics, findings: unique };
}
