/**
 * Event Monitor - Minimal undetectable event capture using CDP Runtime.addBinding
 */

export default class EventMonitor {
    constructor(target) {
        this.target = target;
        this.isMonitoring = false;
        this.eventHandlers = new Map();
        this.lastUrl = null;
        this.capturedEvents = [];
    }

    async start() {
        if (this.isMonitoring) {
            console.log("[CDP Event Monitor] Already monitoring, skipping start");
            return;
        }

        console.log(`[CDP Event Monitor] Starting monitoring for target ${this.target.id}`);
        this.isMonitoring = true;
        this.lastUrl = this.target.url;
        this.capturedEvents = [];

        // Enable required CDP domains
        console.log("[CDP Event Monitor] Enabling CDP domains...");
        await this.target.enable("Page");
        await this.target.enable("Runtime");
        await this.target.enable("Network");
        console.log("[CDP Event Monitor] CDP domains enabled");

        // Set up event listeners
        console.log("[CDP Event Monitor] Setting up event listeners...");
        this.setupEventListeners();

        // Inject stealthy monitor
        console.log("[CDP Event Monitor] Injecting stealth script...");
        await this.injectStealthyMonitor();

        console.log("[CDP Event Monitor] Started monitoring with stealth script");
    }

    setupEventListeners() {
        // Page navigation with full details (Pure CDP)
        const navHandler = async (params) => {
            const frame = params.frame;
            const isMainFrame = !frame.parentId;

            console.log(`[CDP Event Monitor] Navigation detected: ${frame.url} (main: ${isMainFrame})`);

            // Skip about:blank and other non-meaningful URLs
            const newUrl = frame.url;
            if (!newUrl || newUrl === "about:blank" || newUrl === "about:srcdoc") {
                console.log(`[CDP Event Monitor] Skipping non-meaningful URL: ${newUrl}`);
                return;
            }

            // Get viewport dimensions via CDP
            let width = null;
            let height = null;
            try {
                const metrics = await this.target.send("Page.getLayoutMetrics");
                if (metrics && metrics.cssLayoutViewport) {
                    width = metrics.cssLayoutViewport.clientWidth;
                    height = metrics.cssLayoutViewport.clientHeight;
                }
            } catch (e) {
                console.warn("[CDP Event Monitor] Could not get viewport dimensions:", e);
            }

            // Capture navigation event with all details (only for meaningful URLs)
            // Always capture for main frame (including refreshes)
            if (isMainFrame) {
                this.captureEvent({
                    type: "navigation",
                    url: newUrl,
                    previousUrl: this.lastUrl,
                    isMainFrame: true,
                    frameId: frame.id,
                    frameName: frame.name || "main",
                    viewportWidth: width,
                    viewportHeight: height,
                    isRefresh: newUrl === this.lastUrl
                });
                this.lastUrl = newUrl;
            } else if (newUrl !== this.lastUrl) {
                // For iframes, only capture if URL changed
                this.captureEvent({
                    type: "navigation",
                    url: newUrl,
                    previousUrl: this.lastUrl,
                    isMainFrame: false,
                    frameId: frame.id,
                    frameName: frame.name || "iframe",
                    viewportWidth: width,
                    viewportHeight: height
                });
            }
        };
        this.target.on("Page.frameNavigated", navHandler);
        this.eventHandlers.set("Page.frameNavigated", navHandler);

        // Page load complete event (Pure CDP)
        const loadHandler = async (params) => {
            console.log("[CDP Event Monitor] Page load complete");

            // Get final viewport dimensions after load
            let width = null;
            let height = null;
            try {
                const metrics = await this.target.send("Page.getLayoutMetrics");
                if (metrics && metrics.cssLayoutViewport) {
                    width = metrics.cssLayoutViewport.clientWidth;
                    height = metrics.cssLayoutViewport.clientHeight;
                }
            } catch (e) {
                console.warn("[CDP Event Monitor] Could not get viewport dimensions:", e);
            }

            this.captureEvent({
                type: "pageLoadComplete",
                url: this.lastUrl,
                viewportWidth: width,
                viewportHeight: height,
                timestamp: params.timestamp
            });
        };
        this.target.on("Page.loadEventFired", loadHandler);
        this.eventHandlers.set("Page.loadEventFired", loadHandler);

        // Note: Form submissions are now tracked via injected script (document.addEventListener('submit'))
        // This avoids duplicate POST requests from page refreshes and navigation

        // Runtime binding for our stealth monitor
        const bindingHandler = (params) => {
            console.log("[CDP Event Monitor] Runtime.bindingCalled event received:", params);
            if (params.name === "__cdp__") {
                try {
                    const event = JSON.parse(params.payload);
                    console.log("[CDP Event Monitor] Parsed event:", event.type);
                    this.captureEvent(event);
                } catch (e) {
                    console.error("[CDP Event Monitor] Error parsing binding payload:", e, params.payload);
                }
            }
        };
        this.target.on("Runtime.bindingCalled", bindingHandler);
        this.eventHandlers.set("Runtime.bindingCalled", bindingHandler);
    }

    async injectStealthyMonitor() {
        // ...existing code from injectStealthyMonitor...
    }

    captureEvent(event) {
        if (!this.isMonitoring) {
            console.warn("[CDP Event Monitor] Event captured but monitoring is off");
            return;
        }

        event.timestamp = Date.now();

        // Handle events with eventId (like input fields) - replace existing instead of adding new
        if (event.eventId && event.isUpdate) {
            // Find existing event with same eventId
            const existingIndex = this.capturedEvents.findIndex((e) => e.eventId === event.eventId);

            if (existingIndex >= 0) {
                // Replace existing event but keep original sequenceId and timestamp
                const originalSequenceId = this.capturedEvents[existingIndex].sequenceId;
                const originalTimestamp = this.capturedEvents[existingIndex].timestamp;
                event.sequenceId = originalSequenceId;
                event.timestamp = originalTimestamp; // Keep original time for replay timing
                event.lastUpdated = Date.now(); // Track when it was last modified
                this.capturedEvents[existingIndex] = event;
                console.log(
                    `[CDP Event Monitor] Event ${event.sequenceId} UPDATED (eventId: ${event.eventId}): ${event.type}`,
                    event
                );
            } else {
                // First time seeing this eventId, add as new event
                event.sequenceId = this.capturedEvents.length;
                this.capturedEvents.push(event);
                console.log(
                    `[CDP Event Monitor] Event ${event.sequenceId} captured (eventId: ${event.eventId}): ${event.type}`,
                    event
                );
            }
        } else {
            // Regular event - always add new
            event.sequenceId = this.capturedEvents.length;
            this.capturedEvents.push(event);
            console.log(`[CDP Event Monitor] Event ${event.sequenceId} captured: ${event.type}`, event);
        }

        // Emit for real-time monitoring
        console.log(`[CDP Event Monitor] Emitting 'monitor.event' for ${event.type}`);
        this.target.emit("monitor.event", event);
    }

    getEvents() {
        return [...this.capturedEvents];
    }

    getSequentialScript() {
        if (this.capturedEvents.length === 0) {
            return "// No events captured";
        }

        let script = `// Sequential Event Replay Script
// Generated: ${new Date().toISOString()}
// Events: ${this.capturedEvents.length}

(async function replayEvents() {
	const wait = (ms) => new Promise(r => setTimeout(r, ms));
	let startTime = ${this.capturedEvents[0].timestamp};
    
`;

        this.capturedEvents.forEach((event, i) => {
            if (i > 0) {
                const delay = event.timestamp - this.capturedEvents[i - 1].timestamp;
                script += `    await wait(${delay});\n`;
            }

            script += `    // Event ${i + 1}: ${event.type}\n`;

            switch (event.type) {
                case "click":
                    script += `    document.querySelector('${event.selector}')?.click();\n`;
                    break;
                case "input":
                    script += `    (() => { const el = document.querySelector('${
                        event.selector
                    }'); if (el) { el.value = ${JSON.stringify(
                        event.value
                    )}; el.dispatchEvent(new Event('input', {bubbles:true})); el.dispatchEvent(new Event('change', {bubbles:true})); }})();\n`;
                    break;
                case "formSubmit":
                    script += `    document.querySelector('${event.selector}')?.submit();\n`;
                    break;
                case "navigation":
                    script += `    window.location.href = '${event.url}';\n`;
                    break;
                case "scroll":
                    script += `    window.scrollTo(${event.x}, ${event.y});\n`;
                    break;
                case "mouseMove":
                    script += `    // Mouse moved from (${event.from.x},${event.from.y}) to (${event.to.x},${event.to.y}), distance: ${event.distance}px\n`;
                    break;
                case "keypress":
                    script += `    // Keypress: ${event.key}${event.ctrl ? " (Ctrl)" : ""}${
                        event.alt ? " (Alt)" : ""
                    }\n`;
                    break;
            }

            script += "\n";
        });

        script += `    console.log('Replay complete - ${this.capturedEvents.length} events');
})();`;

        return script;
    }

    clearEvents() {
        this.capturedEvents = [];
    }

    async stop() {
        if (!this.isMonitoring) return;

        this.isMonitoring = false;

        // Remove all event listeners
        for (let [event, handler] of this.eventHandlers.entries()) {
            this.target.off(event, handler);
        }
        this.eventHandlers.clear();

        console.log("[CDP Event Monitor] Stopped monitoring -", this.capturedEvents.length, "events captured");
        return this.capturedEvents;
    }
}
// ...existing code from Recorder.js...
