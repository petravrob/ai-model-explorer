import { lazy, Suspense } from "react";
import { Route, Routes } from "react-router-dom";

import { ModelBrowser } from "@/features/models";
import NotFound from "@/features/layout/components/NotFound/NotFound";
import { translate } from "@/i18n/translate";
import { LogoLoader, PageContainer } from "@/ui";
import { ROUTE_PATHS } from "./paths";

// Detail modelu se stahuje zvlášť, aby první načtení domovské stránky nezdržoval
// kód, který je potřeba až po otevření konkrétního modelu.
const ModelDetailPage = lazy(
    () => import("@/features/models/components/ModelDetailPage/ModelDetailPage")
);

/** Zástupný obsah, který se ukáže jen po dobu stahování kódu detailu. */
function DetailPageFallback() {
    return (
        <PageContainer>
            <LogoLoader label={translate("common:loadingModels")} />
        </PageContainer>
    );
}

/** Centralizovaná routovací tabulka celé aplikace. */
function AppRoutes() {
    return (
        <Routes>
            {/* Veřejné stránky */}
            <Route
                path={ROUTE_PATHS.home}
                element={<ModelBrowser />}
            />

            <Route
                path={ROUTE_PATHS.modelDetail}
                element={
                    <Suspense fallback={<DetailPageFallback />}>
                        <ModelDetailPage />
                    </Suspense>
                }
            />

            {/* Neznámá adresa */}
            <Route
                path={ROUTE_PATHS.notFound}
                element={<NotFound />}
            />
        </Routes>
    );
}

export default AppRoutes;
