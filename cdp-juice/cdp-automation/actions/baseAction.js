class BaseAction {
    // Subclasses should set a static `id` string and optional `title` and `model`.
    // Example model: [{ name: 'selector', type: 'selector', required: true }]

    static id;
    static label = "";
    static title;
    static model = [
        //{ name: 'paramName', type: 'string', required: false, description: '...' }
    ];

    // Base model fields that are available on all actions
    static baseModel = [
        {
            name: "label",
            type: "string",
            required: false,
            label: "Step Label",
            description: "Optional label to identify this step in the workflow"
        },
        {
            name: "beforeDelay",
            type: "number",
            required: false,
            default: 0,
            description: "Wait (ms) before executing this action",
            field: { width: "50%" }
        },
        {
            name: "afterDelay",
            type: "number",
            required: false,
            default: 0,
            description: "Wait (ms) after executing this action",
            field: { width: "50%" }
        }
    ];

    constructor(params = {}) {
        this.params = params;
    }

    // Helper to wait for a specified duration
    async wait(ms) {
        if (!ms || ms <= 0) return;
        return new Promise((resolve) => setTimeout(resolve, ms));
    }

    // Wrapper that executes delays around the action
    async execute(context) {
        // Execute before delay
        const beforeDelay = Number(this.params.beforeDelay) || 0;
        if (beforeDelay > 0) {
            console.log(`[BaseAction] Waiting ${beforeDelay}ms before action...`);
            await this.wait(beforeDelay);
        }

        // Execute the actual action
        const result = await this.run(context);

        // Execute after delay
        const afterDelay = Number(this.params.afterDelay) || 0;
        if (afterDelay > 0) {
            console.log(`[BaseAction] Waiting ${afterDelay}ms after action...`);
            await this.wait(afterDelay);
        }

        return result;
    }

    // Implement this to perform the action. Must return a Promise.
    async run(context) {
        throw new Error("run() not implemented on action");
    }

    // Optional: validate after run. Return truthy value if successful.
    async validate(context) {
        return true;
    }

    // Helper to merge provided params with defaults (if any provided by subclass)
    static normalizeParams(params) {
        return Object.assign({}, params);
    }
}

export default BaseAction;
