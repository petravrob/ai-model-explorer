import { handleApiResponse } from "@/api/apiUtils";
import { API_URL } from "@/config";
import { getCurrentLanguage } from "@/i18n";
import { translate } from "@/i18n/translate";
import { AIModel, ModelFilters, ModelInsights } from "@/features/models";
import { MODELS_PER_PAGE } from "../modelPagingConfig";
import type { ModelSortKey } from "../modelSortsConfig";
import type { ModelTabKey } from "../modelTabsConfig";

/**
 * Adresa API s aktuálním jazykem rozhraní.
 *
 * Server podle `lang` vrací popisky a přehledy v češtině nebo angličtině,
 * takže každý požadavek na data modelů musí parametr nést.
 */
const apiUrl = (path: string, params: URLSearchParams = new URLSearchParams()): string => {
    params.set("lang", getCurrentLanguage());

    const query = params.toString();

    return `${API_URL}${path}${query ? `?${query}` : ""}`;
};

/** Jedna stránka výpisu a informace, jestli jsou na serveru další. */
export interface ModelsPage {
    models: AIModel[];
    hasMore: boolean;
    nextCursor: string | null;
    // Pozice, odkud server naváže další stránkou (u jazykového filtru se liší od počtu vrácených modelů)
    nextOffset: number;
}

/** Odkud stránku načíst - navázáním na kurzor, nebo od zadané pozice. */
export interface ModelsPaging {
    offset?: number;
    limit?: number;
    cursor?: string | null;
}

/** Sestaví dotazovací řetězec ze zvolených filtrů (žádný filtr = bez parametrů). */
const buildFiltersQuery = (filters: ModelFilters): string => {

    const params = new URLSearchParams();

    // Klíče kategorií filtrů se stanou názvy opakovatelných parametrů (např. „tasks=text-generation“)
    Object.entries(filters).forEach(([key, values]) =>
        values.forEach((value) => params.append(key, value))
    );

    const query = params.toString();

    return query ? `?${query}` : "";
};

/** Metadata přednačtení zapsaná skriptem v index.html. */
interface PrefetchedModelsHeader {
    lang: string;
    sort: string;
    tab: string;
    limit: number;
    // Slib s výsledkem - čeká se na něj, aby se nespustil duplicitní dotaz
    promise: Promise<PrefetchedModelsPayload | null>;
}

/** Výpis přednačtený skriptem v index.html. */
interface PrefetchedModelsPayload {
    models: AIModel[];
    hasMore: boolean;
    nextCursor: string | null;
    nextOffset: number;
}

declare global {
    interface Window {
        __AI_MODELS_PREFETCH__?: PrefetchedModelsHeader | null;
    }
}

/**
 * Vrátí výpis přednačtený skriptem v index.html, když přesně odpovídá právě
 * požadovanému výchozímu dotazu (žádné filtry, výchozí řazení a štítek, první stránka).
 * Přednačtení běží souběžně se stahováním aplikačního kódu, takže se první
 * vykreslení modelů nemusí zdržovat dalším čekáním na API.
 */
const takePrefetchedModels = async (
    filters: ModelFilters | undefined,
    sort: ModelSortKey | undefined,
    tab: ModelTabKey | undefined,
    paging: ModelsPaging,
    language: string
): Promise<ModelsPage | null> => {
    const pending = window.__AI_MODELS_PREFETCH__;

    if (!pending) {
        return null;
    }

    const hasActiveFilters = filters
        ? Object.values(filters).some((values) => values.length > 0)
        : false;

    const matches =
        !hasActiveFilters &&
        (sort ?? "popularity") === pending.sort &&
        (tab ?? "all") === pending.tab &&
        !paging.cursor &&
        (paging.offset ?? 0) === 0 &&
        (paging.limit ?? MODELS_PER_PAGE) === pending.limit &&
        language === pending.lang;

    if (!matches) {
        return null;
    }

    // Přednačtený výsledek se použije jen jednou, další dotazy jdou na server
    window.__AI_MODELS_PREFETCH__ = null;

    const prefetched = await pending.promise;

    if (!prefetched) {
        return null;
    }

    return {
        models: prefetched.models,
        hasMore: prefetched.hasMore,
        nextCursor: prefetched.nextCursor,
        nextOffset: prefetched.nextOffset,
    };
};

/** Načte stránku modelů podle filtrů, štítku a řazení. */
export const getModels = async (
    filters?: ModelFilters,
    sort?: ModelSortKey,
    tab?: ModelTabKey,
    paging: ModelsPaging = {},
    signal?: AbortSignal
): Promise<ModelsPage> => {

    const prefetched = await takePrefetchedModels(filters, sort, tab, paging, getCurrentLanguage());

    if (prefetched) {
        return prefetched;
    }

    const params = filters ? new URLSearchParams(buildFiltersQuery(filters).slice(1)) : new URLSearchParams();

    if (sort) {
        params.set("sort", sort);
    }

    if (tab) {
        params.set("tab", tab);
    }

    // Server vrátí jen požadovanou část výpisu a k tomu, jestli má další (meta.hasMore)
    params.set("offset", String(paging.offset ?? 0));
    params.set("limit", String(paging.limit ?? MODELS_PER_PAGE));

    // Kurzor z předchozí odpovědi má přednost, server ho pošle jen u jednoho výpisu
    if (paging.cursor) {
        params.set("cursor", paging.cursor);
    }

    const response = await fetch(
        apiUrl("/api/models", params),
        {
            method: "GET",
            signal,
        }
    );

    const data = await handleApiResponse<AIModel[]>(
        response,
        translate("models:errors.loadModels")
    );

    const models = data.data as AIModel[];

    return {
        models,
        hasMore: data.meta?.hasMore === true,
        nextCursor: typeof data.meta?.nextCursor === "string" ? data.meta.nextCursor : null,
        // Bez pozice od serveru se naváže počtem vrácených modelů
        nextOffset: typeof data.meta?.nextOffset === "number" ? data.meta.nextOffset : (paging.offset ?? 0) + models.length,
    };
};


// Probíhající a hotové dotazy na avatary autorů – stejný autor se stahuje jen jednou
const avatarRequests = new Map<string, Promise<string | null>>();

/** Načte adresu avataru autora ze serveru (na pozadí, neblokuje výpis modelů). */
export const getAuthorAvatar = async (
    author: string
): Promise<string | null> => {

    const pendingRequest = avatarRequests.get(author);

    if (pendingRequest) {
        return pendingRequest;
    }

    const request = (async (): Promise<string | null> => {

        try {

            const response = await fetch(
                apiUrl(`/api/models/avatar/${encodeURIComponent(author)}`),
                { method: "GET" }
            );

            const data = await handleApiResponse<{ avatarUrl: string | null }>(
                response,
                translate("models:errors.loadAvatar")
            );

            return (data.data as { avatarUrl: string | null }).avatarUrl;

        } catch {

            // Avatar není podstatný – při chybě zůstane zástupný obrázek modelu
            return null;

        }
    })();

    avatarRequests.set(author, request);

    return request;
};

/** Načte jeden model podle jeho identifikátoru. */
export const getModel = async (
    modelId: string
): Promise<AIModel> => {

    const response = await fetch(
        apiUrl(`/api/models/${encodeURIComponent(modelId)}`),
        {
            method: "GET",
        }
    );

    const data = await handleApiResponse<AIModel>(
        response,
        translate("models:errors.loadModel")
    );

    return data.data as AIModel;
};

/** Připraví přehledy z dokumentace modelu (jednou na verzi dokumentace). */
export const getModelInsights = async (
    modelId: string
): Promise<ModelInsights | null> => {

    const response = await fetch(
        apiUrl(`/api/models/${encodeURIComponent(modelId)}/insights`),
        {
            method: "POST",
        }
    );

    const data = await handleApiResponse<{ modelId: string; insights: ModelInsights | null }>(
        response,
        translate("models:errors.loadInsights")
    );

    return (data.data as { insights: ModelInsights | null }).insights;
};

/** Nechá vygenerovat popisky pro modely, které jsou na stránce vidět. */
export const createDescriptions = async (
    models: AIModel[]
): Promise<{ modelId: string; description: string }[]> => {

    const response = await fetch(apiUrl("/api/models/descriptions"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ models }),
    });

    const data = await handleApiResponse<{ modelId: string; description: string }[]>(
        response,
        translate("models:errors.createDescriptions")
    );

    return data.data as { modelId: string; description: string }[];
};
