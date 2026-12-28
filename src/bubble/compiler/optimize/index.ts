/**
 * OTIMIZAÇÃO da IR.
 *
 * Ponto único de extensão: para adicionar uma passada, escreva o módulo ao lado
 * e chame aqui, na ordem certa. A ordem importa:
 *
 *  1. dobramento de constantes   (expõe literais para as passadas seguintes)
 *  2. simplificação algébrica    (aproveita os literais dobrados)
 *  3. eliminação de código morto (por último: roda no programa inteiro)
 */

import type { IrModule } from '../ir';
import { foldConstants } from './constant-fold';
import { simplifyAlgebra } from './algebraic';
import { eliminateDeadCode } from './dead-code';

export interface OptimizationStats {
  constantFolds: number;
  simplifications: number;
  deadFunctions: number;
  deadGlobals: number;
}

export interface OptimizeResult {
  modules: IrModule[];
  stats: OptimizationStats;
}

export function optimizeProgram(modules: IrModule[]): OptimizeResult {
  const stats: OptimizationStats = {
    constantFolds: 0,
    simplifications: 0,
    deadFunctions: 0,
    deadGlobals: 0,
  };

  const optimized = modules.map((module) => {
    const folded = foldConstants(module);
    const simplified = simplifyAlgebra(folded.module);
    stats.constantFolds += folded.changes;
    stats.simplifications += simplified.changes;
    return simplified.module;
  });

  const dead = eliminateDeadCode(optimized);
  stats.deadFunctions = dead.deadFunctions;
  stats.deadGlobals = dead.deadGlobals;

  return { modules: dead.modules, stats };
}
