import { createNoTopLevelSideEffectsRule } from '../factories/no-top-level-side-effects.js';

export const noTopLevelSideEffectsStrict =
  createNoTopLevelSideEffectsRule('error');
