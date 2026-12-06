export { default as ModelBrowser } from "./components/ModelBrowser/ModelBrowser";

// ModelDetailPage se záměrně nevyexportuje odsud - načítá se lazy v AppRoutes,
// aby nezůstával v hlavním bundlu prvního načtení.

export type { AIModel, ModelInsights } from "./types";
export type { ModelFilters } from "./filters";
