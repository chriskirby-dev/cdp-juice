import BaseAction from "./baseAction.js";

class ClickAction extends BaseAction {
    static id = "click";
    static title = "Click Element";
    static model = [
        { name: "selector", type: "selector", required: true, description: "CSS selector for target element" },
        { name: "button", type: "enum", options: ["left", "right", "middle"], required: false, default: "left" },
        { name: "clickCount", type: "number", required: false, default: 1 },
        { name: "delay", type: "number", required: false, default: 100, description: "ms between down/up" },
        {
            name: "timeout",
            type: "number",
            required: false,
            default: 15000,
            description: "Max time to wait for element (ms)"
        },
        { name: "waitForEvent", type: "boolean", required: false, default: true }
    ];

    static describe(data) {
        return `Click on selector ${data.selector}`;
    }

    constructor(params = {}) {
        super(params);
    }

    async run(context) {
        console.log("[Action click] params=", this.params);
        if (context && this.params.selector) {
            const opts = {
                button: this.params.button || "left",
                clickCount: Number(this.params.clickCount) || 1,
                delay: Number(this.params.delay) || 50,
                waitForEvent: this.params.waitForEvent !== undefined ? !!this.params.waitForEvent : true,
                timeout: this.params.timeout
            };
            const executor =
                (context.helpers && context.helpers.clickElement) ||
                (context.simulator && context.simulator.clickElement);
            if (!executor) {
                return { success: false, error: "no simulator available" };
            }
            const result = await executor.call(
                context.simulator || context.helpers,
                this.params.selector,
                opts,
                this.params.context
            );
            console.log("[Action click] result=", result);
            if (!result || result.success === false) {
                return { success: false, error: result && result.error ? result.error : "click failed" };
            }
            return { success: true, detail: result };
        }
        return { success: true, note: "simulated" };
    }
}

export default ClickAction;
