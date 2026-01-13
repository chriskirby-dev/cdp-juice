import fs from "fs";
import path from "path";
import crypto from "crypto";
import * as url from "url";

// Get current file and directory for resolving protocol files
const __filename = url.fileURLToPath(import.meta.url);
const __dirname = url.fileURLToPath(new URL(".", import.meta.url));
const protocolDir = path.resolve(__dirname, "../../../");
/**
 * Builds an index of Chrome DevTools Protocol domains and commands from protocol JSON files.
 * Reads browser_protocol.json and js_protocol.json, and compiles a lookup structure.
 *
 * @returns {Object} Index with domains and commands for validation and reference.
 * @example
 * {
 *   domains: { Page: { commands: ["enable", ...] }, ... },
 *   commands: { "Page.enable": { domain, description, ... }, ... }
 * }
 */
export function buildCDPIndex(outputDir) {
    // Always use the project root cdp-protocols directory
    if (!fs.existsSync(outputDir)) {
        fs.mkdirSync(outputDir, { recursive: true });
    }
    const files = [path.join(outputDir, "browser_protocol.json"), path.join(outputDir, "js_protocol.json")];
    const index = { domains: {}, commands: {} };
    for (const file of files) {
        // Iterate protocol files and build index
        const protocol = JSON.parse(fs.readFileSync(file, "utf8"));
        for (const domain of protocol.domains) {
            const domainName = domain.domain;
            if (!index.domains[domainName]) {
                index.domains[domainName] = { commands: [] };
            }
            for (const command of domain.commands ?? []) {
                const fqName = `${domainName}.${command.name}`;
                index.domains[domainName].commands.push(command.name);
                index.commands[fqName] = {
                    domain: domainName,
                    description: command.description ?? "",
                    parameters: command.parameters ?? [],
                    returns: command.returns ?? [],
                    experimental: !!command.experimental,
                    deprecated: !!command.deprecated
                };
            }
        }
    }
    // Sort commands for each domain alphabetically
    for (const d of Object.values(index.domains)) {
        d.commands.sort();
    }
    return index;
}

/**
 * Syncs Chrome DevTools Protocol files from the official CDN and updates local copies if changed.
 * Also builds and writes a protocol index for use by other modules.
 *
 * @param {string} [outputDir="./cdp-protocols"] - Directory to store protocol files and index.
 * @returns {Promise<Object>} The protocol index (domains and commands).
 * @throws {Error} If protocol files cannot be downloaded.
 */
export default async function syncProtocols(outputDir = "cdp-protocols") {
    const BASE_URL = "https://cdn.jsdelivr.net/npm/devtools-protocol@latest/json";
    const files = ["browser_protocol.json", "js_protocol.json"];
    // Always output to the project root cdp-protocols directory
    outputDir = path.resolve(protocolDir, outputDir || "");
    console.log(outputDir);
    fs.mkdirSync(outputDir, { recursive: true });
    // Ensure output directory exists
    const results = [];
    for (const file of files) {
        // Download and update each protocol file if changed
        const url = `${BASE_URL}/${file}`;
        const filePath = path.join(outputDir, file);
        const response = await fetch(url);
        if (!response.ok) {
            throw new Error(`Failed to download ${file}: ${response.statusText}`);
        }
        const remoteData = JSON.parse(await response.text());
        const remoteHash = hash(JSON.stringify(remoteData));
        let status = "created";
        if (fs.existsSync(filePath)) {
            const localData = JSON.parse(fs.readFileSync(filePath, "utf8"));
            const localHash = hash(JSON.stringify(localData));
            if (localHash === remoteHash) {
                status = "unchanged";
            } else {
                fs.writeFileSync(filePath, JSON.stringify(remoteData, null, 2), "utf8");
                status = "updated";
            }
        } else {
            fs.writeFileSync(filePath, JSON.stringify(remoteData, null, 2), "utf8");
            status = "created";
        }
        results.push({ file, status });
    }
    const changed = results.filter((result) => result.status !== "unchanged");
    // If any files changed, rebuild and write index
    const indexPath = path.join(outputDir, "index.json");
    let index;
    if (changed.length > 0 || !fs.existsSync(indexPath)) {
        console.log(`${changed.length} protocol files updated.`);
        index = buildCDPIndex(outputDir);
        fs.writeFileSync(indexPath, JSON.stringify(index, null, 2), "utf8");
    } else {
        index = fs.readFileSync(indexPath, "utf8");
    }
    return index;
}

/**
 * Hashes a string using SHA-256 for change detection.
 * @param {string} data - Data to hash.
 * @returns {string} Hex digest of hash.
 */
function hash(data) {
    return crypto.createHash("sha256").update(data).digest("hex");
}

syncProtocols();
