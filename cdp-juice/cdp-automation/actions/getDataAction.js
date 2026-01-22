/**
 * GetDataAction - Retrieve data from the global workflow data object
 * Can use retrieved data in log messages or for validation
 */
import BaseAction from "./baseAction.js";

class GetDataAction extends BaseAction {
    static id = "get-data";
    static title = "Get Data";
    static model = [
        { name: "key", type: "text", label: "Key", required: true },
        { name: "logValue", type: "boolean", label: "Log value to console", default: true }
    ];

    async run(context) {
        const { key, logValue = true } = this.params;

        if (!key) {
            return { success: false, error: "Key is required" };
        }

        try {
            if (!context.data) {
                return {
                    success: false,
                    error: "No data object available. Use set-data action first."
                };
            }

            const value = context.data[key];

            if (value === undefined) {
                return {
                    success: false,
                    error: `Key '${key}' not found in data object`,
                    availableKeys: Object.keys(context.data)
                };
            }

            if (logValue) {
                console.log(`[Action get-data] ${key} = ${JSON.stringify(value)}`);
            }

            return {
                success: true,
                key,
                value,
                type: typeof value,
                availableKeys: Object.keys(context.data)
            };
        } catch (error) {
            console.error(`[Action get-data] Error:`, error);
            return {
                success: false,
                error: error.message || "Failed to get data"
            };
        }
    }
}

export default GetDataAction;
