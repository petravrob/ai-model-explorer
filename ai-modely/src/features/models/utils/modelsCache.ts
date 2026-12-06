import type { AppLanguage } from "@/i18n";

import type { ModelFilters } from "../filters";
import type { ModelSortKey } from "../modelSortsConfig";
import type { ModelTabKey } from "../modelTabsConfig";
import type { AIModel } from "../types";

// Poslední výpisy se drží v paměti stránky i v localStorage, aby se zobrazily
// okamžitě - jak po návratu z detailu, tak při dalším otevření aplikace.

// Při přeplnění se paměťová cache vyprázdní, ať paměť neroste
const MODELS_CACHE_LIMIT = 12;

// Kolik výpisů se navíc ukládá do localStorage (každý obsahuje desítky modelů)
const STORAGE_ENTRIES_LIMIT = 3;

const STORAGE_PREFIX = "ai-modely:models:";

/** Záznam uložený na disku s časem posledního zápisu. */
interface StoredEntry {
    savedAt: number;
    models: AIModel[];
}

const modelsCache = new Map<string, AIModel[]>();

/** Klíč výpisu podle jazyka, štítku, řazení a filtrů. */
export const buildModelsCacheKey = (
    filters: ModelFilters,
    sort: ModelSortKey,
    tab: ModelTabKey,
    language: AppLanguage
): string =>
    JSON.stringify({
        language,
        sort,
        tab,
        filters: Object.entries(filters).sort(([a], [b]) => a.localeCompare(b)),
    });

/** Klíč, pod kterým se výpis ukládá v localStorage. */
const storageKeyFor = (key: string): string => `${STORAGE_PREFIX}${key}`;

/** Výpis načtený z localStorage (null, když chybí nebo je nečitelný). */
const readStoredModels = (key: string): AIModel[] | null => {
    try {
        const raw = window.localStorage.getItem(storageKeyFor(key));

        if (!raw) {
            return null;
        }

        const entry = JSON.parse(raw) as StoredEntry;

        return Array.isArray(entry.models) ? entry.models : null;
    } catch {
        return null;
    }
};

/** Záznamy v localStorage seřazené od nejstaršího zápisu. */
const listStoredEntries = (): Array<{ storageKey: string; savedAt: number }> => {
    try {
        const entries: Array<{ storageKey: string; savedAt: number }> = [];

        for (let index = 0; index < window.localStorage.length; index += 1) {
            const storageKey = window.localStorage.key(index);

            if (!storageKey || !storageKey.startsWith(STORAGE_PREFIX)) {
                continue;
            }

            const raw = window.localStorage.getItem(storageKey);
            const entry = raw ? (JSON.parse(raw) as StoredEntry) : null;

            entries.push({ storageKey, savedAt: entry?.savedAt ?? 0 });
        }

        return entries.sort((a, b) => a.savedAt - b.savedAt);
    } catch {
        return [];
    }
};

/** Uloží výpis do localStorage a nejstarší záznamy smaže, ať úložiště nepřeteče. */
const writeStoredModels = (key: string, models: AIModel[]): void => {
    try {
        const storageKey = storageKeyFor(key);

        // Záznam se stejným klíčem se přepíše, ostatní nejstarší se mažou
        const others = listStoredEntries().filter((entry) => entry.storageKey !== storageKey);
        const excess = others.length + 1 - STORAGE_ENTRIES_LIMIT;

        for (let index = 0; index < excess; index += 1) {
            window.localStorage.removeItem(others[index].storageKey);
        }

        const entry: StoredEntry = { savedAt: Date.now(), models };

        window.localStorage.setItem(storageKey, JSON.stringify(entry));
    } catch {
        // Plné nebo nedostupné úložiště - na disku se výpis neuloží
    }
};

/** Uložený výpis (null, když se ještě nenačetl). */
export const readCachedModels = (key: string): AIModel[] | null => {
    const fromMemory = modelsCache.get(key);

    if (fromMemory) {
        return fromMemory;
    }

    const fromStorage = readStoredModels(key);

    if (fromStorage) {
        modelsCache.set(key, fromStorage);
        return fromStorage;
    }

    return null;
};

/** Uloží výpis pro další zobrazení. */
export const saveCachedModels = (
    key: string,
    models: AIModel[]
): void => {

    if (modelsCache.size >= MODELS_CACHE_LIMIT && !modelsCache.has(key)) {
        modelsCache.clear();
    }

    modelsCache.set(key, models);

    writeStoredModels(key, models);
};
