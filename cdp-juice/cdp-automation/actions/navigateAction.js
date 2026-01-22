import BaseAction from "./baseAction.js";

class NavigateAction extends BaseAction {
    static id = "navigate";
    static title = "Navigate";
    static model = [
        { name: "url", type: "string", required: true, label: "URL" },
        { name: "waitForLoad", type: "boolean", default: true, label: "Wait for page load" },
        { name: "timeout", type: "number", default: 30000, label: "Load timeout (ms)" }
    ];

    constructor(params = {}) {
        super(params);
    }

    static describe(data) {
        if (!data) return "";
        const url = data.url || data.navigateTo || "";
        return url ? url : "Navigate";
    }

    async run(context) {
        console.log("[Action navigate] params=", this.params);
        const { url, waitForLoad = true, timeout = 30000 } = this.params;

        if (context) {
            const hasHelperNav = context.helpers && typeof context.helpers.navigate === "function";
            if (hasHelperNav) {
                await context.helpers.navigate(url, this.params.context);
            } else {
                const navigator = (context.target && context.target.navigate) || null;
                if (navigator && typeof navigator === "function") {
                    await navigator.call(context.target || context.helpers, url);
                }
            }

            // Wait for page load to complete using CDP Page.loadEventFired (no script injection)
            if (waitForLoad && context.rawWs) {
                try {
                    console.log("[Action navigate] Waiting for page load via CDP...");
                    const startTime = Date.now();

                    // Use CDP Page domain to wait for load event
                    await new Promise((resolve, reject) => {
                        const timeoutId = setTimeout(() => {
                            cleanup();
                            console.log("[Action navigate] Load timeout reached");
                            resolve(); // Don't fail, just continue
                        }, timeout);

                        const loadHandler = () => {
                            cleanup();
                            console.log(`[Action navigate] Page loaded in ${Date.now() - startTime}ms`);
                            resolve();
                        };

                        const cleanup = () => {
                            clearTimeout(timeoutId);
                            if (context.rawWs) {
                                context.rawWs.removeListener("Page.loadEventFired", loadHandler);
                            }
                        };

                        // Listen for load event
                        context.rawWs.on("Page.loadEventFired", loadHandler);

                        // Enable Page domain if not already enabled
                        context.rawWs.send("Page.enable").catch(() => {});
                    });
                } catch (e) {
                    console.warn("[Action navigate] Page load wait failed:", e.message);
                }
            } else if (waitForLoad && context.target) {
                // Use CDP Page.loadEventFired event (proper CDP approach)
                try {
                    console.log("[Action navigate] Waiting for page load via CDP event...");
                    const startTime = Date.now();

                    await context.target.enable("Page");

                    // Wait for Page.loadEventFired event
                    await new Promise((resolve, reject) => {
                        const timeoutId = setTimeout(() => {
                            context.target.off("Page.loadEventFired", handler);
                            reject(new Error("Page load timeout"));
                        }, timeout);

                        const handler = () => {
                            clearTimeout(timeoutId);
                            context.target.off("Page.loadEventFired", handler);
                            resolve();
                        };

                        context.target.on("Page.loadEventFired", handler);
                    });

                    console.log(`[Action navigate] Page loaded in ${Date.now() - startTime}ms`);
                } catch (e) {
                    console.warn("[Action navigate] Page load wait failed:", e.message);
                }

                // Visual overlay now auto-injects on all navigations via Page.addScriptToEvaluateOnNewDocument

                return { success: true, url };
            }
        }
        // Fallback: return the navigation instruction
        return { success: true, navigateTo: url };
    }
}

export default NavigateAction;
