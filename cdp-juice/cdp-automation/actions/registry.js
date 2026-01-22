// Auto-discovering action registry
// Scans the actions folder and dynamically loads all action files

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const map = {};

async function register(klass) {
    if (!klass || !klass.id) throw new Error("action class must have static id");
    // Combine base model fields with action-specific model
    const { default: BaseAction } = await import("./baseAction.js");
    const combinedModel = [...(klass.model || []), ...(BaseAction.baseModel || [])];
    // Priority: label > title > id (but skip empty strings)
    const displayLabel = (klass.label && klass.label.trim()) || klass.title || klass.id;
    map[klass.id] = { id: klass.id, title: displayLabel, model: combinedModel, klass };
}

function list() {
    return Object.values(map);
}

function get(id) {
    return map[id];
}

function getAction(id) {
    const entry = map[id];
    return entry ? entry.klass : null;
}

function formatFilename(filename) {
    // Convert "clickAction.js" -> "Click Action"
    return filename
        .replace(/Action\.js$/i, "")
        .replace(/([A-Z])/g, " $1")
        .trim()
        .replace(/^\w/, (c) => c.toUpperCase());
}

// Auto-discover and register all action files
async function loadActions() {
    const actionsDir = __dirname;
    const files = fs.readdirSync(actionsDir);

    console.log(`[Registry] Scanning ${actionsDir} for action files...`);

    for (const file of files) {
        // Skip non-JS files, baseAction.js, and registry.js itself
        if (!file.endsWith(".js") || file === "baseAction.js" || file === "registry.js") {
            continue;
        }

        try {
            const filePath = path.join(actionsDir, file);

            // Check if file is empty
            const stats = fs.statSync(filePath);
            if (stats.size === 0) {
                console.log(`[Registry] ⊘ Skipped ${file} (empty file)`);
                continue;
            }

            // Use dynamic import for ES6 modules
            const fileUrl = `file:///${filePath.replace(/\\/g, "/")}`;
            const module = await import(fileUrl);
            const ActionClass = module.default;

            if (ActionClass && typeof ActionClass === "function" && ActionClass.id) {
                // Priority for display label: label > title > formatted filename
                const displayLabel = ActionClass.label || ActionClass.title || formatFilename(file);
                await register(ActionClass);
                console.log(`[Registry] ✓ Loaded ${file} (${ActionClass.id}: ${displayLabel})`);
            } else {
                console.warn(`[Registry] ✗ ${file} does not export a valid action class`);
            }
        } catch (e) {
            console.error(`[Registry] ✗ Failed to load ${file}:`, e.message);
        }
    }

    console.log(`[Registry] Successfully loaded ${Object.keys(map).length} actions`);
}

// Load all actions on module initialization
await loadActions();

export { list, get, getAction, register };
