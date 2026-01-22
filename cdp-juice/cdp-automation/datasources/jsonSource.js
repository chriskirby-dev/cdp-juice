/**
 * JSON Data Source - Handles JSON file-based data
 */

import fs from "fs";
import path from "path";

class JSONSource {
    constructor(config) {
        this.config = config;
        this.data = null;
    }

    /**
     * Load JSON data from file
     */
    async connect() {
        try {
            let filePath = this.config.path;

            // Handle relative paths
            if (!path.isAbsolute(filePath)) {
                filePath = path.resolve(process.cwd(), filePath);
            }

            // Check if file exists
            if (!fs.existsSync(filePath)) {
                throw new Error(`JSON file not found: ${filePath}`);
            }

            // Read and parse JSON
            const content = fs.readFileSync(filePath, "utf8");
            this.data = JSON.parse(content);

            console.log(`[JSONSource] Loaded data from: ${filePath}`);
            return this.data;
        } catch (err) {
            console.error("[JSONSource] Load error:", err);
            throw err;
        }
    }

    /**
     * Disconnect (no-op for JSON)
     */
    disconnect() {
        this.data = null;
        console.log("[JSONSource] Disconnected");
    }

    /**
     * Save updated JSON data back to file
     */
    async save(newData) {
        try {
            let filePath = this.config.path;

            // Handle relative paths
            if (!path.isAbsolute(filePath)) {
                filePath = path.resolve(process.cwd(), filePath);
            }

            // Update in-memory data
            this.data = newData;

            // Write to file with pretty formatting
            fs.writeFileSync(filePath, JSON.stringify(newData, null, 2), "utf8");

            console.log(`[JSONSource] Saved data to: ${filePath}`);
            return { success: true };
        } catch (err) {
            console.error("[JSONSource] Save error:", err);
            throw err;
        }
    }

    /**
     * Set a property at a specific path
     * @param {string} propertyPath - Path like "phone" or "data.user.email"
     * @param {any} value - Value to set (will be typed based on valueType)
     * @param {string} valueType - Type: string, number, boolean, object, array
     * @param {boolean} evaluateJs - If true, evaluate value as JavaScript expression
     */
    async setProperty(propertyPath, value, valueType = "string", evaluateJs = false) {
        if (!this.data) {
            throw new Error("Not connected - data not loaded");
        }

        try {
            // Convert value to proper type
            let typedValue = value;

            // Evaluate as JavaScript if requested
            if (evaluateJs && typeof value === "string") {
                try {
                    // Create a safe evaluation context with common utilities
                    const evalContext = {
                        Date,
                        Math,
                        JSON,
                        String,
                        Number,
                        Boolean,
                        Array,
                        Object,
                        console
                    };
                    // Use Function constructor for safer evaluation than eval()
                    const func = new Function(...Object.keys(evalContext), `return (${value})`);
                    typedValue = func(...Object.values(evalContext));
                } catch (err) {
                    throw new Error(`JavaScript evaluation error: ${err.message}`);
                }
            }
            // Check for null value first (before type conversion)
            else if (
                value === null ||
                value === "null" ||
                (typeof value === "string" && value.trim().toLowerCase() === "null")
            ) {
                typedValue = null;
            } else {
                switch (valueType) {
                    case "number":
                        typedValue = Number(value);
                        if (isNaN(typedValue)) throw new Error(`Invalid number: ${value}`);
                        break;
                    case "boolean":
                        typedValue = value === "true" || value === true;
                        break;
                    case "object":
                        typedValue = typeof value === "string" ? JSON.parse(value) : value;
                        break;
                    case "array":
                        typedValue = typeof value === "string" ? JSON.parse(value) : value;
                        if (!Array.isArray(typedValue)) throw new Error("Value is not an array");
                        break;
                    case "null":
                        typedValue = null;
                        break;
                    case "string":
                    default:
                        typedValue = String(value);
                }
            }

            // Remove leading $. if present
            propertyPath = propertyPath.replace(/^\$\.?/, "");

            // Split path and navigate to parent
            const parts = propertyPath.split(".");
            let current = this.data;

            // Navigate to the parent object
            for (let i = 0; i < parts.length - 1; i++) {
                const part = parts[i];

                // Handle array indexing: items[0]
                const arrayMatch = part.match(/^([^[]+)\[(\d+)\]$/);
                if (arrayMatch) {
                    const [, key, index] = arrayMatch;
                    if (!current[key]) current[key] = [];
                    if (!current[key][parseInt(index)]) current[key][parseInt(index)] = {};
                    current = current[key][parseInt(index)];
                } else {
                    if (!current[part]) current[part] = {};
                    current = current[part];
                }
            }

            // Set the final property
            const lastPart = parts[parts.length - 1];
            const arrayMatch = lastPart.match(/^([^[]+)\[(\d+)\]$/);
            if (arrayMatch) {
                const [, key, index] = arrayMatch;
                if (!current[key]) current[key] = [];
                current[key][parseInt(index)] = typedValue;
            } else {
                current[lastPart] = typedValue;
            }

            // Save to file
            await this.save(this.data);

            console.log(`[JSONSource] Set property ${propertyPath} = ${typedValue}`);

            // Execute triggers if any are configured
            await this.executeTriggers(propertyPath);

            return { success: true, value: typedValue };
        } catch (err) {
            console.error("[JSONSource] setProperty error:", err);
            throw err;
        }
    }

    /**
     * Execute triggers for a property
     */
    async executeTriggers(propertyPath) {
        const triggers = this.config.triggers || [];
        const matchingTriggers = triggers.filter((t) => t.watchProperty === propertyPath);

        for (const trigger of matchingTriggers) {
            try {
                console.log(`[JSONSource] Executing trigger: ${trigger.watchProperty} -> ${trigger.setProperty}`);
                await this.setProperty(
                    trigger.setProperty,
                    trigger.setValue,
                    trigger.setType || "string",
                    trigger.evaluateJs || false
                );
            } catch (err) {
                console.error(`[JSONSource] Trigger execution error:`, err);
                // Continue with other triggers even if one fails
            }
        }
    }

    /**
     * Query JSON data using JSONPath-like syntax
     * Supports: $.items, $.users[0], $.data.items
     */
    async query(queryPath, params = []) {
        if (!this.data) {
            throw new Error("Not connected - data not loaded");
        }

        try {
            let result = this.data;

            // Remove leading $. if present
            queryPath = queryPath.replace(/^\$\.?/, "");

            // Empty path returns all data
            if (!queryPath) {
                return {
                    success: true,
                    rows: Array.isArray(result) ? result : [result],
                    count: Array.isArray(result) ? result.length : 1
                };
            }

            // Split path and traverse
            const parts = queryPath.split(".");
            for (const part of parts) {
                // Handle array indexing: items[0]
                const arrayMatch = part.match(/^([^[]+)\[(\d+)\]$/);
                if (arrayMatch) {
                    const [, key, index] = arrayMatch;
                    result = result[key];
                    if (Array.isArray(result)) {
                        result = result[parseInt(index)];
                    }
                } else {
                    result = result[part];
                }

                if (result === undefined) {
                    return {
                        success: false,
                        error: `Path not found: ${queryPath}`,
                        rows: [],
                        count: 0
                    };
                }
            }

            // Ensure result is array
            const rows = Array.isArray(result) ? result : [result];

            console.log(`[JSONSource] Query executed: ${queryPath} (${rows.length} rows)`);

            return {
                success: true,
                rows: rows,
                count: rows.length
            };
        } catch (err) {
            console.error("[JSONSource] Query error:", err);
            return {
                success: false,
                error: err.message,
                rows: [],
                count: 0
            };
        }
    }

    /**
     * Test connection
     */
    async test() {
        return this.data !== null;
    }
}

export default JSONSource;
