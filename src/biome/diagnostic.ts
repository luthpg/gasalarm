import { registerDiagnostic } from '@biomejs/runtime/plugin';
import { type GasalarmRuleName, PLUGIN_NAME } from '../spec.js';

export function reportBiomeDiagnostic(
  ruleName: GasalarmRuleName,
  element: Parameters<typeof registerDiagnostic>[0],
  severity: Parameters<typeof registerDiagnostic>[1],
  message: string,
): void {
  registerDiagnostic(
    element,
    severity,
    `[${PLUGIN_NAME}/${ruleName}] ${message}`,
  );
}
