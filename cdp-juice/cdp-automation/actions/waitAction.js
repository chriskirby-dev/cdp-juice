import BaseAction from "./baseAction.js";

class WaitAction extends BaseAction {
    static id = "wait";
    static title = "Wait";
    static model = [
        {
            name: "type",
            type: "enum",
            options: ["duration", "element", "visible", "disappear", "text", "url", "networkIdle", "pageLoad"],
            default: "duration",
            required: true,
            label: "Wait Type"
        },
        {
            name: "duration",
            type: "number",
            label: "Duration (ms)",
            description: "Milliseconds to wait (for duration type)"
        },
        {
            name: "selector",
            type: "selector",
            label: "Element Selector",
            description: "Element to wait for (element/visible/disappear types)"
        },
        { name: "text", type: "text", label: "Text Content", description: "Text to wait for (text type)" },
        { name: "url", type: "text", label: "URL Pattern", description: "URL to match (regex or exact, for url type)" },
        { name: "timeout", type: "number", label: "Timeout (ms)", default: 30000, description: "Maximum time to wait" },
        {
            name: "pollInterval",
            type: "number",
            label: "Poll Interval (ms)",
            default: 100,
            description: "Check interval for conditions"
        }
    ];

    constructor(params = {}) {
        super(params);
    }

    async waitForDuration(duration) {
        console.log(`[Action wait] Waiting ${duration}ms`);
        await new Promise((r) => setTimeout(r, duration));
        return { success: true, type: "duration", waited: duration };
    }

    async waitForElement(selector, timeout, pollInterval, context) {
        console.log(`[Action wait] Waiting for element: ${JSON.stringify(selector)}`);
        const startTime = Date.now();

        if (context.helpers && context.helpers.waitForElement) {
            try {
                await context.helpers.waitForElement(selector, { timeout }, this.params.context);
                return { success: true, type: "element", selector, elapsed: Date.now() - startTime };
            } catch (error) {
                return { success: false, type: "element", error: error.message, elapsed: Date.now() - startTime };
            }
        }

        // Try CDP DOM method if available (pure CDP, no script injection)
        if (context.cdpDomHelper && typeof selector === "string") {
            while (Date.now() - startTime < timeout) {
                try {
                    const exists = await context.cdpDomHelper.elementExists(selector);
                    if (exists) {
                        return {
                            success: true,
                            type: "element",
                            selector,
                            method: "cdp",
                            elapsed: Date.now() - startTime
                        };
                    }
                } catch (e) {
                    // CDP failed, will fall through to eval method
                    console.log("[Action wait] CDP method failed, using eval fallback");
                    break;
                }
                await new Promise((r) => setTimeout(r, pollInterval));
            }
            if (Date.now() - startTime >= timeout) {
                return {
                    success: false,
                    type: "element",
                    error: "Timeout waiting for element (CDP)",
                    elapsed: Date.now() - startTime
                };
            }
        }

        // Fallback to eval implementation
        while (Date.now() - startTime < timeout) {
            try {
                const evalFn =
                    context.helpers && context.helpers.evalInContext
                        ? context.helpers.evalInContext
                        : context.target.eval;
                const existsResp = await evalFn(
                    `(function() { const sel = ${JSON.stringify(
                        selector
                    )}; const selectorStr = typeof sel === 'string' ? sel : sel.selector; if (!selectorStr) return false; const el = document.querySelector(selectorStr); return el !== null; })()`,
                    this.params && this.params.context
                );
                const exists = existsResp && existsResp.result && existsResp.result.value;
                if (exists) {
                    return {
                        success: true,
                        type: "element",
                        selector,
                        method: "eval",
                        elapsed: Date.now() - startTime
                    };
                }
            } catch (e) {
                // Continue polling
            }
            await new Promise((r) => setTimeout(r, pollInterval));
        }

        return {
            success: false,
            type: "element",
            error: "Timeout waiting for element",
            elapsed: Date.now() - startTime
        };
    }

    async waitForVisible(selector, timeout, pollInterval, context) {
        console.log(`[Action wait] Waiting for element to be visible: ${JSON.stringify(selector)}`);
        const startTime = Date.now();

        // Try CDP DOM method if available (pure CDP, no script injection)
        if (context.cdpDomHelper && typeof selector === "string") {
            while (Date.now() - startTime < timeout) {
                try {
                    const visible = await context.cdpDomHelper.isElementFullyVisible(selector);
                    if (visible) {
                        return {
                            success: true,
                            type: "visible",
                            selector,
                            method: "cdp",
                            elapsed: Date.now() - startTime
                        };
                    }
                } catch (e) {
                    // CDP failed, will fall through to eval method
                    console.log("[Action wait] CDP method failed, using eval fallback");
                    break;
                }
                await new Promise((r) => setTimeout(r, pollInterval));
            }
            if (Date.now() - startTime >= timeout) {
                return {
                    success: false,
                    type: "visible",
                    error: "Timeout waiting for element to be visible (CDP)",
                    elapsed: Date.now() - startTime
                };
            }
        }

        // Fallback to eval implementation
        while (Date.now() - startTime < timeout) {
            try {
                const evalFn =
                    context.helpers && context.helpers.evalInContext
                        ? context.helpers.evalInContext
                        : context.target.eval;
                const visibleResp = await evalFn(
                    `(function() { const sel = ${JSON.stringify(
                        selector
                    )}; const selectorStr = typeof sel === 'string' ? sel : sel.selector; if (!selectorStr) return false; const el = document.querySelector(selectorStr); if (!el) return false; const style = window.getComputedStyle(el); const rect = el.getBoundingClientRect(); return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0' && rect.width > 0 && rect.height > 0; })()`,
                    this.params && this.params.context
                );
                const visible = visibleResp && visibleResp.result && visibleResp.result.value;
                if (visible) {
                    return {
                        success: true,
                        type: "visible",
                        selector,
                        method: "eval",
                        elapsed: Date.now() - startTime
                    };
                }
            } catch (e) {
                // Continue polling
            }
            await new Promise((r) => setTimeout(r, pollInterval));
        }

        return {
            success: false,
            type: "visible",
            error: "Timeout waiting for element to be visible",
            elapsed: Date.now() - startTime
        };
    }

    async waitForDisappear(selector, timeout, pollInterval, context) {
        console.log(`[Action wait] Waiting for element to disappear: ${JSON.stringify(selector)}`);
        const startTime = Date.now();

        // Try CDP DOM method if available (pure CDP, no script injection)
        if (context.cdpDomHelper && typeof selector === "string") {
            while (Date.now() - startTime < timeout) {
                try {
                    const exists = await context.cdpDomHelper.elementExists(selector);
                    if (!exists) {
                        return {
                            success: true,
                            type: "disappear",
                            selector,
                            method: "cdp",
                            elapsed: Date.now() - startTime
                        };
                    }
                } catch (e) {
                    // Element not found = disappeared
                    return {
                        success: true,
                        type: "disappear",
                        selector,
                        method: "cdp",
                        elapsed: Date.now() - startTime
                    };
                }
                await new Promise((r) => setTimeout(r, pollInterval));
            }
            if (Date.now() - startTime >= timeout) {
                return {
                    success: false,
                    type: "disappear",
                    error: "Timeout waiting for element to disappear (CDP)",
                    elapsed: Date.now() - startTime
                };
            }
        }

        // Fallback to eval implementation
        while (Date.now() - startTime < timeout) {
            try {
                const evalFn =
                    context.helpers && context.helpers.evalInContext
                        ? context.helpers.evalInContext
                        : context.target.eval;
                const existsResp = await evalFn(
                    `(function() { const sel = ${JSON.stringify(
                        selector
                    )}; const selectorStr = typeof sel === 'string' ? sel : sel.selector; if (!selectorStr) return false; const el = document.querySelector(selectorStr); return el !== null; })()`,
                    this.params && this.params.context
                );
                const exists = existsResp && existsResp.result && existsResp.result.value;
                if (!exists) {
                    return {
                        success: true,
                        type: "disappear",
                        selector,
                        method: "eval",
                        elapsed: Date.now() - startTime
                    };
                }
            } catch (e) {
                // Element not found = disappeared
                return { success: true, type: "disappear", selector, method: "eval", elapsed: Date.now() - startTime };
            }
            await new Promise((r) => setTimeout(r, pollInterval));
        }

        return {
            success: false,
            type: "disappear",
            error: "Timeout waiting for element to disappear",
            elapsed: Date.now() - startTime
        };
    }

    async waitForText(text, timeout, pollInterval, context) {
        console.log(`[Action wait] Waiting for text: "${text}"`);
        const startTime = Date.now();

        while (Date.now() - startTime < timeout) {
            try {
                // Try CDP XPath search first (pure CDP, no script injection)
                if (context.rawWs) {
                    try {
                        // Use XPath to search for text content (case-insensitive)
                        const xpathQuery = `//*[contains(translate(text(), 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz'), '${text
                            .toLowerCase()
                            .replace(/'/g, "\\'")}')]`;

                        // Get document root
                        const doc = await context.rawWs.send("DOM.getDocument", { depth: 0 });

                        // Perform XPath search
                        const searchResult = await context.rawWs.send("DOM.performSearch", {
                            query: xpathQuery,
                            includeUserAgentShadowDOM: true
                        });

                        if (searchResult.resultCount > 0) {
                            // Clean up search
                            await context.rawWs.send("DOM.discardSearchResults", {
                                searchId: searchResult.searchId
                            });

                            return {
                                success: true,
                                type: "text",
                                text,
                                elapsed: Date.now() - startTime,
                                method: "cdp-xpath",
                                resultCount: searchResult.resultCount
                            };
                        }

                        // Clean up search
                        await context.rawWs.send("DOM.discardSearchResults", {
                            searchId: searchResult.searchId
                        });
                    } catch (cdpError) {
                        console.log("[Action wait] CDP XPath search failed, using eval:", cdpError.message);
                    }
                }

                // Fallback: Use eval (script injection)
                const evalFn =
                    context.helpers && context.helpers.evalInContext
                        ? context.helpers.evalInContext
                        : context.target.eval;
                const foundResp = await evalFn(
                    `(function() { const searchText = ${JSON.stringify(
                        text
                    )}; const body = document.body.innerText || document.body.textContent; return body.toLowerCase().includes(searchText.toLowerCase()); })()`,
                    this.params && this.params.context
                );
                const found = foundResp && foundResp.result && foundResp.result.value;
                if (found) {
                    return {
                        success: true,
                        type: "text",
                        text,
                        elapsed: Date.now() - startTime,
                        method: "eval"
                    };
                }
            } catch (e) {
                // Continue polling
            }
            await new Promise((r) => setTimeout(r, pollInterval));
        }

        return {
            success: false,
            type: "text",
            error: "Timeout waiting for text to appear",
            elapsed: Date.now() - startTime
        };
    }

    async waitForUrl(urlPattern, timeout, pollInterval, context) {
        console.log(`[Action wait] Waiting for URL: ${urlPattern}`);
        const startTime = Date.now();

        while (Date.now() - startTime < timeout) {
            try {
                // Try CDP method first (pure CDP, no script injection)
                if (context.rawWs) {
                    try {
                        const history = await context.rawWs.send("Page.getNavigationHistory");
                        const currentUrl = history.entries[history.currentIndex].url;

                        // Try as regex first, then as exact match
                        let matches = false;
                        try {
                            const regex = new RegExp(urlPattern);
                            matches = regex.test(currentUrl);
                        } catch (e) {
                            matches = currentUrl.includes(urlPattern);
                        }

                        if (matches) {
                            return {
                                success: true,
                                type: "url",
                                pattern: urlPattern,
                                currentUrl,
                                elapsed: Date.now() - startTime,
                                method: "cdp"
                            };
                        }
                    } catch (cdpError) {
                        // Fall back to eval method
                        console.log("[Action wait] CDP URL check failed, using eval:", cdpError.message);
                    }
                }

                // Fallback: Use eval (script injection)
                const evalFn =
                    context.helpers && context.helpers.evalInContext
                        ? context.helpers.evalInContext
                        : context.target.eval;
                const urlResp = await evalFn("window.location.href", this.params && this.params.context);
                const currentUrl = urlResp && urlResp.result && urlResp.result.value ? urlResp.result.value : urlResp;

                // Try as regex first, then as exact match
                let matches = false;
                try {
                    const regex = new RegExp(urlPattern);
                    matches = regex.test(currentUrl);
                } catch (e) {
                    matches = currentUrl.includes(urlPattern);
                }

                if (matches) {
                    return {
                        success: true,
                        type: "url",
                        pattern: urlPattern,
                        currentUrl,
                        elapsed: Date.now() - startTime,
                        method: "eval"
                    };
                }
            } catch (e) {
                // Continue polling
            }
            await new Promise((r) => setTimeout(r, pollInterval));
        }

        return {
            success: false,
            type: "url",
            error: "Timeout waiting for URL change",
            elapsed: Date.now() - startTime
        };
    }

    async waitForNetworkIdle(timeout, context) {
        console.log(`[Action wait] Waiting for network idle`);
        const startTime = Date.now();

        // Wait for no network activity for 500ms
        const idleTime = 500;
        let lastActivity = Date.now();
        let requestCount = 0;

        try {
            // Enable Network domain if available
            if (context.rawWs && context.rawWs.send) {
                await context.rawWs.send("Network.enable", {});

                // Track network requests
                const handler = (method, params) => {
                    if (method === "Network.requestWillBeSent" || method === "Network.responseReceived") {
                        lastActivity = Date.now();
                        requestCount++;
                    }
                };

                context.rawWs.on("event", handler);

                while (Date.now() - startTime < timeout) {
                    if (Date.now() - lastActivity >= idleTime) {
                        context.rawWs.off("event", handler);
                        return {
                            success: true,
                            type: "networkIdle",
                            requests: requestCount,
                            elapsed: Date.now() - startTime
                        };
                    }
                    await new Promise((r) => setTimeout(r, 100));
                }

                context.rawWs.off("event", handler);
            } else {
                // Fallback: just wait fixed duration
                await new Promise((r) => setTimeout(r, 1000));
                return { success: true, type: "networkIdle", elapsed: Date.now() - startTime };
            }
        } catch (e) {
            console.warn("[Action wait] Network idle tracking failed, using fallback:", e.message);
            await new Promise((r) => setTimeout(r, 1000));
            return { success: true, type: "networkIdle", elapsed: Date.now() - startTime };
        }

        return {
            success: false,
            type: "networkIdle",
            error: "Timeout waiting for network idle",
            elapsed: Date.now() - startTime
        };
    }

    async waitForPageLoad(timeout, context) {
        console.log(`[Action wait] Waiting for page load`);
        const startTime = Date.now();

        try {
            const evalFn =
                context.helpers && context.helpers.evalInContext ? context.helpers.evalInContext : context.target.eval;
            const readyResp = await evalFn(
                `new Promise((resolve) => { if (document.readyState === 'complete') { resolve(true); } else { window.addEventListener('load', () => resolve(true)); setTimeout(() => resolve(false), ${timeout}); } })`,
                this.params && this.params.context
            );
            const ready = readyResp && readyResp.result && readyResp.result.value ? readyResp.result.value : readyResp;

            if (ready) {
                return { success: true, type: "pageLoad", elapsed: Date.now() - startTime };
            } else {
                return {
                    success: false,
                    type: "pageLoad",
                    error: "Timeout waiting for page load",
                    elapsed: Date.now() - startTime
                };
            }
        } catch (e) {
            return { success: false, type: "pageLoad", error: e.message, elapsed: Date.now() - startTime };
        }
    }

    async run(context) {
        const {
            type = "duration",
            duration = 1000,
            selector,
            text,
            url,
            timeout = 30000,
            pollInterval = 100
        } = this.params;

        try {
            switch (type) {
                case "duration":
                    return await this.waitForDuration(duration);

                case "element":
                    if (!selector) {
                        return { success: false, error: "Selector required for element wait" };
                    }
                    return await this.waitForElement(selector, timeout, pollInterval, context);

                case "visible":
                    if (!selector) {
                        return { success: false, error: "Selector required for visible wait" };
                    }
                    return await this.waitForVisible(selector, timeout, pollInterval, context);

                case "disappear":
                    if (!selector) {
                        return { success: false, error: "Selector required for disappear wait" };
                    }
                    return await this.waitForDisappear(selector, timeout, pollInterval, context);

                case "text":
                    if (!text) {
                        return { success: false, error: "Text required for text wait" };
                    }
                    return await this.waitForText(text, timeout, pollInterval, context);

                case "url":
                    if (!url) {
                        return { success: false, error: "URL pattern required for url wait" };
                    }
                    return await this.waitForUrl(url, timeout, pollInterval, context);

                case "networkIdle":
                    return await this.waitForNetworkIdle(timeout, context);

                case "pageLoad":
                    return await this.waitForPageLoad(timeout, context);

                default:
                    return { success: false, error: `Unknown wait type: ${type}` };
            }
        } catch (error) {
            console.error(`[Action wait] Error:`, error);
            return { success: false, error: error.message };
        }
    }
}

export default WaitAction;
