/**
 * Puente al contrato del plano. `apps/web` todavía no declara `@arquiagent/plan-contract` entre sus
 * paquetes; cuando lo haga, basta con cambiar esta ruta. Solo tipos: no llega nada al navegador.
 */
export type {
  Command,
  CommandOption,
  PlanDoc,
  Target,
  View,
} from "../../../../packages/plan-contract/src/index.ts";
