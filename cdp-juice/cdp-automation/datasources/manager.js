/**
 * Data Source Manager - Manages multiple data sources for workflow automation
 */

import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

class DataSourceManager {
    constructor(dataSourcesDir) {
        this.dataSourcesDir = dataSourcesDir || path.join(__dirname, "..", "datasources-config");
        this.sources = new Map();
        this.connections = new Map();

        // Ensure datasources directory exists
        if (!fs.existsSync(this.dataSourcesDir)) {
            fs.mkdirSync(this.dataSourcesDir, { recursive: true });
        }

        // Load saved data sources
        this.loadDataSources();
    }

    /**
     * Convert name to slug format (dash-separated)
     */
    toSlug(text) {
        return text
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-+|-+$/g, "");
    }

    /**
     * Resolve data source by name or slug
     */
    resolveDataSource(nameOrSlug) {
        // Try direct name lookup first
        if (this.sources.has(nameOrSlug)) {
            return this.sources.get(nameOrSlug);
        }

        // Try slug lookup - find source whose slug matches
        for (const [name, source] of this.sources.entries()) {
            if (this.toSlug(name) === nameOrSlug) {
                return source;
            }
        }

        return null;
    }

    /**
     * Load data source configurations from disk
     */
    loadDataSources() {
        try {
            const configFile = path.join(this.dataSourcesDir, "sources.json");
            if (fs.existsSync(configFile)) {
                const config = JSON.parse(fs.readFileSync(configFile, "utf8"));
                this.sources = new Map(Object.entries(config));
                console.log(`[DataSourceManager] Loaded ${this.sources.size} data sources`);
            }
        } catch (err) {
            console.error("[DataSourceManager] Error loading data sources:", err);
        }
    }

    /**
     * Save data source configurations to disk
     */
    saveDataSources() {
        try {
            const configFile = path.join(this.dataSourcesDir, "sources.json");
            const config = Object.fromEntries(this.sources);
            fs.writeFileSync(configFile, JSON.stringify(config, null, 2), "utf8");
            console.log(`[DataSourceManager] Saved ${this.sources.size} data sources`);
        } catch (err) {
            console.error("[DataSourceManager] Error saving data sources:", err);
            throw err;
        }
    }

    /**
     * Register a new data source
     */
    register(name, config) {
        if (!name || !config || !config.type) {
            throw new Error("Data source requires name and config with type");
        }

        this.sources.set(name, {
            name,
            type: config.type,
            config: config,
            createdAt: new Date().toISOString()
        });

        this.saveDataSources();
        return { success: true, name };
    }

    /**
     * Remove a data source
     */
    unregister(name) {
        if (!this.sources.has(name)) {
            throw new Error(`Data source '${name}' not found`);
        }

        // Close connection if open
        if (this.connections.has(name)) {
            this.disconnect(name);
        }

        this.sources.delete(name);
        this.saveDataSources();
        return { success: true };
    }

    /**
     * List all registered data sources
     */
    list() {
        return Array.from(this.sources.values()).map((source) => ({
            name: source.name,
            type: source.type,
            connected: this.connections.has(source.name),
            createdAt: source.createdAt
        }));
    }

    /**
     * Get a specific data source configuration by name or slug
     */
    get(nameOrSlug) {
        return this.resolveDataSource(nameOrSlug);
    }

    /**
     * Connect to a data source by name or slug
     */
    async connect(nameOrSlug) {
        const source = this.resolveDataSource(nameOrSlug);
        if (!source) {
            throw new Error(`Data source '${nameOrSlug}' not found`);
        }

        const name = source.name; // Use actual name for connections map

        // Return existing connection if available
        if (this.connections.has(name)) {
            return this.connections.get(name);
        }

        // Create new connection based on type
        let connection;
        switch (source.type) {
            case "sqlite":
                const SQLiteSourceModule = await import("./sqliteSource.js");
                const SQLiteSource = SQLiteSourceModule.default;
                connection = new SQLiteSource(source.config);
                await connection.connect();
                break;

            case "json":
                const JSONSourceModule = await import("./jsonSource.js");
                const JSONSource = JSONSourceModule.default;
                connection = new JSONSource(source.config);
                await connection.connect();
                break;

            default:
                throw new Error(`Unknown data source type: ${source.type}`);
        }

        this.connections.set(name, connection);
        console.log(`[DataSourceManager] Connected to '${name}' (${source.type})`);
        return connection;
    }

    /**
     * Disconnect from a data source
     */
    disconnect(name) {
        const connection = this.connections.get(name);
        if (connection && typeof connection.disconnect === "function") {
            connection.disconnect();
        }
        this.connections.delete(name);
        console.log(`[DataSourceManager] Disconnected from '${name}'`);
    }

    /**
     * Execute a query on a data source
     */
    async query(name, queryString, params = []) {
        const connection = await this.connect(name);
        return await connection.query(queryString, params);
    }

    /**
     * Set a property/value in a data source.
     * Backwards-compatible helper used by actions expecting `manager.set(name, field, value)`.
     */
    async set(nameOrSlug, propertyPath, value, valueType = "string", evaluateJs = false) {
        const connection = await this.connect(nameOrSlug);

        // JSONSource provides setProperty
        if (connection && typeof connection.setProperty === "function") {
            return await connection.setProperty(propertyPath, value, valueType, evaluateJs);
        }

        // SQLiteSource or other connections may implement execute/query
        // For now, throw a helpful error so callers can handle or the caller can choose a JSON data source.
        throw new Error("Data source does not support set operations (no setProperty implemented)");
    }

    /**
     * Close all connections
     */
    closeAll() {
        for (const name of this.connections.keys()) {
            this.disconnect(name);
        }
    }

    /**
     * Save configuration (alias for saveDataSources)
     */
    async saveConfig() {
        this.saveDataSources();
    }
}

export default DataSourceManager;
