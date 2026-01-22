import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import EmailWaitAction from "./actions/emailWaitAction.js";
import DataSourceManager from "./datasources/manager.js";

async function loadWorkflow() {
    const __filename = fileURLToPath(import.meta.url);
    const __dirname = path.dirname(__filename);
    const wfPath = path.join(__dirname, "workflows", "assurance-wireless.json");
    if (!fs.existsSync(wfPath)) throw new Error("Workflow not found: " + wfPath);
    const raw = fs.readFileSync(wfPath, "utf8");
    return JSON.parse(raw);
}

async function findEmailWaitParams(workflow) {
    if (!workflow) return null;
    const steps = workflow.steps || workflow.actions || [];
    for (const step of steps) {
        if (step.action === "email-wait") return step.params || step;
    }
    return null;
}

async function run() {
    try {
        const workflow = await loadWorkflow();
        const params = await findEmailWaitParams(workflow);
        if (!params) throw new Error("No email-wait step found in workflow");

        console.log("Using params:", params);

        const action = new EmailWaitAction(params);

        const dsManager = new DataSourceManager();

        const context = {
            data: {},
            dataSourceManager: dsManager
        };

        console.log("[Runner] Starting email-wait (this may wait for server notifications)...");
        const result = await action.run(context);
        console.log("[Runner] Result:", result);

        // Close any data source connections
        try {
            dsManager.closeAll();
        } catch (e) {}

        process.exit(result && result.success ? 0 : 2);
    } catch (err) {
        console.error("[Runner] Error:", err && err.message);
        process.exit(1);
    }
}

run();
