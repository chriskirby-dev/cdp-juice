/**
 * SetDataAction - Store data in the global workflow data object
 * Example use cases:
 * - Store scraped text for later use
 * - Save element coordinates
 * - Keep track of workflow state
 * - Store API responses
 */
import BaseAction from "./baseAction.js";

class SetDataAction extends BaseAction {
    static id = "set-data";
    static title = "Set Data";
    static model = [
        { name: "key", type: "text", label: "Key", required: true },
        { name: "value", type: "text", label: "Value", required: true },
        {
            name: "type",
            type: "select",
            label: "Value Type",
            options: ["string", "number", "boolean", "json"],
            default: "string"
        }
    ];

    async run(context) {
        const { key, value, type = "string" } = this.params;

        if (!key) {
            return { success: false, error: "Key is required" };
        }

        try {
            let parsedValue = value;

            // Parse value based on type
            switch (type) {
                case "number":
                    parsedValue = parseFloat(value);
                    if (isNaN(parsedValue)) {
                        return { success: false, error: "Invalid number value" };
                    }
                    break;
                case "boolean":
                    parsedValue = value === "true" || value === "1";
                    break;
                case "json":
                    try {
                        parsedValue = JSON.parse(value);
                    } catch (e) {
                        return { success: false, error: "Invalid JSON value: " + e.message };
                    }
                    break;
                default:
                    parsedValue = String(value);
            }

            // Store in global data object
            if (!context.data) {
                context.data = {};
            }
            context.data[key] = parsedValue;

            console.log(`[Action set-data] Set ${key} = ${JSON.stringify(parsedValue)}`);

            return {
                success: true,
                key,
                value: parsedValue,
                dataKeys: Object.keys(context.data)
            };
        } catch (error) {
            console.error(`[Action set-data] Error:`, error);
            return {
                success: false,
                error: error.message || "Failed to set data"
            };
        }
    }
}

export default SetDataAction;
