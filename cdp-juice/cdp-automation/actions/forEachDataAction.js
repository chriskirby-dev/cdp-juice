import BaseAction from "./baseAction.js";
import fs from "fs";
import path from "path";

class ForEachDataAction extends BaseAction {
    static id = "forEachData";
    static title = "For Each Data Row";
    static model = [
        {
            name: "dataVariable",
            type: "string",
            required: true,
            description: "Name of data variable from context.data (from queryData)"
        },
        {
            name: "itemVariable",
            type: "string",
            required: false,
            default: "item",
            description: "Variable name for current item"
        },
        { name: "steps", type: "array", required: true, description: "Array of action steps to execute for each row" },
        {
            name: "workflowFile",
            type: "string",
            required: false,
            description: "Optional workflow filename to run for each item (alternative to steps)"
        },
        {
            name: "continueOnError",
            type: "boolean",
            required: false,
            default: false,
            description: "Continue to next item if an error occurs"
        }
    ];

    constructor(params = {}) {
        super(params);
    }

    async run(context) {
        console.log("[Action forEachData] params=", this.params);

        const { dataVariable, itemVariable, steps, continueOnError } = this.params;

        if (!dataVariable || !steps || !Array.isArray(steps)) {
            return { success: false, error: "dataVariable and steps array are required" };
        }

        // Get data from context
        const data = context.data?.[dataVariable];
        if (!data || !Array.isArray(data)) {
            return { success: false, error: `Data variable '${dataVariable}' not found or not an array` };
        }

        const itemVar = itemVariable || "item";
        const results = [];
        let successCount = 0;
        let errorCount = 0;

        console.log(`[Action forEachData] Iterating over ${data.length} items`);

        // Import registry to execute steps
        const registry = require("./registry");

        // If a workflow file is provided, load its steps
        let workflowSteps = steps;
        if (!workflowSteps || workflowSteps.length === 0) {
            if (this.params.workflowFile) {
                try {
                    const wfPath = path.resolve(process.cwd(), "cdp-automation", "workflows", this.params.workflowFile);
                    if (fs.existsSync(wfPath)) {
                        const wf = JSON.parse(fs.readFileSync(wfPath, "utf8"));
                        workflowSteps = wf.steps || [];
                        console.log(
                            `[Action forEachData] Loaded ${workflowSteps.length} steps from workflow file ${this.params.workflowFile}`
                        );
                    } else {
                        console.warn(`[Action forEachData] Workflow file not found: ${wfPath}`);
                    }
                } catch (e) {
                    console.error(`[Action forEachData] Error loading workflow file:`, e && e.message);
                    workflowSteps = [];
                }
            }
        }

        for (let i = 0; i < data.length; i++) {
            const row = data[i];
            console.log(`[Action forEachData] Processing item ${i + 1}/${data.length}`);

            // Create an isolated data context for this item to avoid leaking between iterations
            const itemContext = Object.assign({}, context, {
                data: Object.assign({}, context.data || {})
            });

            itemContext.data[itemVar] = row;
            itemContext.data.currentIndex = i;
            itemContext.data.currentRow = row;

            try {
                // Execute each step
                // Choose steps from either provided steps or loaded workflowSteps
                const activeSteps = workflowSteps && workflowSteps.length ? workflowSteps : steps;

                for (const step of activeSteps) {
                    const actionDef = registry.get(step.action);
                    if (!actionDef) {
                        throw new Error(`Unknown action: ${step.action}`);
                    }

                    // Replace template variables in params with data from current row
                    const resolvedParams = this.resolveParams(step.params, row, context.data);

                    const action = new actionDef.klass(resolvedParams);
                    const result = await action.run(itemContext);

                    if (!result.success) {
                        throw new Error(result.error || "Action failed");
                    }
                }

                successCount++;
                results.push({ index: i, success: true });
            } catch (err) {
                console.error(`[Action forEachData] Error on item ${i}:`, err.message);
                errorCount++;
                results.push({ index: i, success: false, error: err.message });

                if (!continueOnError) {
                    return {
                        success: false,
                        error: `Failed on item ${i + 1}: ${err.message}`,
                        processedCount: i + 1,
                        successCount,
                        errorCount,
                        results
                    };
                }
            }
        }

        console.log(`[Action forEachData] Completed: ${successCount} success, ${errorCount} errors`);

        return {
            success: errorCount === 0 || continueOnError,
            processedCount: data.length,
            successCount,
            errorCount,
            results,
            detail: `Processed ${data.length} items: ${successCount} success, ${errorCount} errors`
        };
    }

    /**
     * Resolve template variables in params
     * Supports {{item.fieldName}} and {{currentIndex}}
     */
    resolveParams(params, row, contextData) {
        if (!params) return params;

        const resolved = {};
        for (const [key, value] of Object.entries(params)) {
            if (typeof value === "string") {
                // Replace {{item.field}} with actual values
                resolved[key] = value.replace(/\{\{([^}]+)\}\}/g, (match, path) => {
                    const parts = path.trim().split(".");
                    let result = contextData;

                    for (const part of parts) {
                        result = result?.[part];
                    }

                    return result !== undefined ? result : match;
                });
            } else {
                resolved[key] = value;
            }
        }

        return resolved;
    }
}

export default ForEachDataAction;
