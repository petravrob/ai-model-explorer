/**
 * Plánovač automatického doplňování obsahu a importu modelů.
 *
 * Několikrát denně (CONTENT_SCHEDULE_INTERVAL_MINUTES, výchozí 4 h) zařadí do fronty
 * všechny modely, kterým chybí popisek nebo přehledy - bez ohledu na to, jestli má někdo
 * otevřenou stránku. Zpracování řeší zpracovatel fronty, který server spouští při startu.
 * Hromadné úlohy mají denní strop (CONTENT_BULK_DAILY_LIMIT), takže zbytek kvóty
 * poskytovatelů zůstává pro modely, které si uživatel právě prohlíží.
 *
 * Navíc (nejvýš jednou za CONTENT_IMPORT_INTERVAL_MINUTES) spustí import modelů všech úloh
 * bez avatarů, aby se katalog plnil i pro filtry, které zatím nikdo neotevřel.
 */

const path = require("node:path");
const { spawn } = require("node:child_process");

const {
    SUMMARY_ENABLED,
    CONTENT_SCHEDULE_ENABLED,
    CONTENT_SCHEDULE_STARTUP_DELAY_MS,
    CONTENT_SCHEDULE_INTERVAL_MINUTES,
    CONTENT_BULK_DAILY_LIMIT,
    CONTENT_IMPORT_ENABLED,
    CONTENT_IMPORT_INTERVAL_MINUTES,
    CONTENT_IMPORT_PER_TASK,
} = require("../config/env");
const { enqueueMissingContent } = require("./contentBackfill");

/** Jedno doplnění: zařadí do fronty vše, co dosud chybí. */
async function runBackfill() {
    if (!SUMMARY_ENABLED) {
        return;
    }

    try {
        const { totalModels, enqueuedDescriptions, enqueuedInsights } = await enqueueMissingContent("all");

        console.log(
            `Automatické doplňování: z ${totalModels} modelů zařazeno ` +
            `${enqueuedDescriptions} popisků a ${enqueuedInsights} přehledů.`
        );
    } catch (error) {
        console.error("Automatické doplňování chybějících textů selhalo:", error);
    }
}

// Kdy naposledy proběhl automatický import modelů (0 = ještě nikdy)
let lastImportAt = 0;

/** Spustí import modelů všech úloh v samostatném procesu (bez avatarů - rychle a nenáročně). */
function runImport() {
    if (!CONTENT_IMPORT_ENABLED) {
        return;
    }

    if (Date.now() - lastImportAt < CONTENT_IMPORT_INTERVAL_MINUTES * 60 * 1000) {
        return;
    }

    lastImportAt = Date.now();

    const projectDir = path.join(__dirname, "..");
    const scriptPath = path.join(projectDir, "scripts", "importModels.js");

    const child = spawn(
        process.execPath,
        [scriptPath, "--skip-avatars", `--per-task=${CONTENT_IMPORT_PER_TASK}`],
        { cwd: projectDir, stdio: "ignore" }
    );

    child.on("error", (error) => console.error("Automatický import modelů selhal:", error.message));
    child.on("exit", (code) => {
        if (code === 0) {
            console.log("Automatický import modelů všech úloh je hotový.");
        } else {
            console.error(`Automatický import modelů skončil s kódem ${code}.`);
        }
    });
}

/** Jeden cyklus: případný import (nejvýš jednou za den) + doplnění chybějících textů. */
async function runCycle() {
    runImport();
    await runBackfill();
}

let intervalTimer = null;

/** Spustí plánovač doplňování a importu (neblokuje). */
function startContentScheduler() {
    if (!CONTENT_SCHEDULE_ENABLED) {
        console.log("Automatické doplňování textů je vypnuté (CONTENT_SCHEDULE_ENABLED=false).");

        return;
    }

    if (!SUMMARY_ENABLED) {
        console.log("Automatické doplňování textů je vypnuté (chybí SUMMARY_API_KEY).");

        return;
    }

    // První cyklus krátce po startu - hostingu, který se uspává, se tak žádný chybějící
    // obsah neztratí ani mezi pravidelnými běhy.
    const startupTimer = setTimeout(() => {
        void runCycle();
    }, CONTENT_SCHEDULE_STARTUP_DELAY_MS);

    startupTimer.unref();

    intervalTimer = setInterval(() => {
        void runCycle();
    }, CONTENT_SCHEDULE_INTERVAL_MINUTES * 60 * 1000);

    // Neudržuje proces při životě jen kvůli plánovači
    intervalTimer.unref();

    console.log(
        `Automatické doplňování běží každých ${CONTENT_SCHEDULE_INTERVAL_MINUTES} min ` +
        `(import ${CONTENT_IMPORT_ENABLED ? "zapnut" : "vypnut"}, denní limit hromadných úloh ${CONTENT_BULK_DAILY_LIMIT}).`
    );
}

module.exports = {
    startContentScheduler,
};