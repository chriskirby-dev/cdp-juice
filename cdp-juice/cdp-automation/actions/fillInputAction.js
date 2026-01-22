import BaseAction from "./baseAction.js";

class FillInputAction extends BaseAction {
    static id = "fillInput";
    static title = "Fill Input";
    static model = [
        { name: "selector", type: "selector", required: true, description: "CSS selector for input element" },
        { name: "text", type: "string", required: true },
        { name: "clear", type: "boolean", required: false, default: true },
        { name: "pressEnter", type: "boolean", required: false, default: false },
        { name: "delay", type: "number", required: false, default: 150, description: "ms between keystrokes" }
    ];

    constructor(params = {}) {
        super(params);
    }

    static describe(data) {
        if (!data) return "Fill input";
        const sel = (() => {
            if (!data.selector) return "[selector]";
            if (typeof data.selector === "string") return data.selector;
            if (typeof data.selector === "object") return data.selector.selector || data.selector.text || "[selector]";
            return String(data.selector);
        })();

        const text = data.text !== undefined && data.text !== null ? String(data.text) : "";
        const displayText = text.length > 60 ? text.slice(0, 60) + "…" : text;
        const parts = [];
        parts.push(`Fill input ${sel}`);
        if (displayText) parts.push(`with "${displayText}"`);
        const flags = [];
        if (data.clear === true) flags.push("clear");
        if (data.pressEnter === true) flags.push("enter");
        if (flags.length) parts.push(`(${flags.join(", ")})`);
        return parts.join(" ");
    }

    async run(context) {
        console.log("[Action type] params=", this.params);
        if (context && this.params.selector) {
            const opts = {
                clear: this.params.clear !== undefined ? !!this.params.clear : true,
                pressEnter: !!this.params.pressEnter,
                verify: false,
                timeout: this.params.timeout
            };
            const executor =
                (context.helpers && context.helpers.fillInput) || (context.simulator && context.simulator.fillInput);
            if (!executor) return { success: false, error: "no simulator available" };
            const result = await executor.call(
                context.simulator || context.helpers,
                this.params.selector,
                this.params.text || "",
                opts,
                this.params.context
            );
            if (result && result.success === false) return { success: false, error: result.error };
            return { success: true, detail: result };
        }
        return { success: true, note: "simulated" };
    }
}

export default FillInputAction;
