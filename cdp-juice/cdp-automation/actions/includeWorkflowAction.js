import BaseAction from "./baseAction.js";
import fs from "fs";
import path from "path";

class IncludeWorkflowAction extends BaseAction {
    static id = "include-workflow";
    static title = "Include Workflow File";
    static model = [
        {
            name: "workflowFile",
            type: "string",
            required: true,
            description: "Workflow filename in workflows/ to include"
        },
        { name: "params", type: "object", required: false, description: "Optional params passed to included workflow" }
    ];

    constructor(params = {}) {
        super(params);
    }

    async run(context) {
        const wfName = this.params.workflowFile;
        if (!wfName) return { success: false, error: "workflowFile is required" };

        try {
            const wfPath = path.resolve(process.cwd(), "cdp-automation", "workflows", wfName);
            if (!fs.existsSync(wfPath)) return { success: false, error: `Workflow file not found: ${wfPath}` };

            const wf = JSON.parse(fs.readFileSync(wfPath, "utf8"));
            const steps = wf.steps || [];

            // Execute steps sequentially using registry
            const registry = require("./registry");

            // Create a child context so included workflow can receive params/data without clobbering parent
            const childContext = Object.assign({}, context, {
                data: Object.assign({}, context.data || {}, this.params.params || {})
            });

            for (let i = 0; i < steps.length; i++) {
                const step = steps[i];
                const actionDef = registry.get(step.action);
                if (!actionDef) {
                    return { success: false, error: `Action not found in included workflow: ${step.action}` };
                }
                const ActionClass = actionDef.klass;
                const resolvedParams = step.params || {};
                const inst = new ActionClass(resolvedParams);
                const result = await inst.run(childContext);
                if (!result || result.success === false) {
                    return {
                        success: false,
                        error: `Included workflow step failed: ${step.action}`,
                        stepIndex: i,
                        detail: result
                    };
                }
            }

            return { success: true, includedSteps: steps.length };
        } catch (err) {
            return { success: false, error: err.message };
        }
    }
}

export default IncludeWorkflowAction;
