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
        // Add CDP binding for stealthy event capture
        await this.target.send("Runtime.addBinding", { name: "__cdp__" });

        // Inject monitoring script that uses the binding
        const monitorScript = `
        (() => {
            if (window.__CDP_MONITOR__) return;
            window.__CDP_MONITOR__ = true;

            const send = (eventData) => {
                try {
                    window.__cdp__(JSON.stringify(eventData));
                } catch (e) {
                    console.error('[CDP Monitor] Failed to send event:', e);
                }
            };

            // Generate unique CSS selector for an element
            const getUniqueSelector = (element) => {
                // Priority 1: ID (if unique)
                if (element.id) {
                    const idSelector = '#' + CSS.escape(element.id);
                    if (document.querySelectorAll(idSelector).length === 1) {
                        return idSelector;
                    }
                }

                // Priority 2: Find closest parent with stable ID (max 3 levels up)
                const findNearestStableId = (el, maxLevels = 3) => {
                    let current = el.parentElement;
                    let levels = 0;
                    
                    while (current && current !== document.body && levels < maxLevels) {
                        if (current.id && !current.id.match(/^(temp|tmp|random|gen|dynamic|[0-9]+$)/i)) {
                            return current;
                        }
                        current = current.parentElement;
                        levels++;
                    }
                    return null;
                };

                const stableParent = findNearestStableId(element);
                if (stableParent) {
                    // Build short path from stable parent
                    const buildShortPath = (from, to) => {
                        const path = [];
                        let current = to;
                        
                        while (current && current !== from) {
                            let selector = current.tagName.toLowerCase();
                            
                            // Add type attribute for inputs (more stable than classes)
                            if (current.tagName === 'INPUT' && current.type) {
                                selector += '[type="' + current.type + '"]';
                            }
                            
                            // Use nth-of-type for brevity (counts only same tag)
                            const parent = current.parentElement;
                            if (parent) {
                                const siblings = Array.from(parent.children).filter(s => s.tagName === current.tagName);
                                if (siblings.length > 1) {
                                    const index = siblings.indexOf(current) + 1;
                                    selector += ':nth-of-type(' + index + ')';
                                }
                            }
                            
                            path.unshift(selector);
                            current = parent;
                        }
                        
                        return path.join(' > ');
                    };

                    const relativePath = buildShortPath(stableParent, element);
                    const fullSelector = '#' + CSS.escape(stableParent.id) + ' > ' + relativePath;
                    
                    if (document.querySelectorAll(fullSelector).length === 1) {
                        return fullSelector;
                    }
                }

                // Priority 3: Name attribute (for form inputs) - short and stable
                if (element.name) {
                    const nameSelector = element.tagName.toLowerCase() + '[name="' + CSS.escape(element.name) + '"]';
                    if (document.querySelectorAll(nameSelector).length === 1) {
                        return nameSelector;
                    }
                }

                // Priority 4: Role + accessible name (semantic and stable)
                if (element.getAttribute('role')) {
                    let roleSelector = '[role="' + CSS.escape(element.getAttribute('role')) + '"]';
                    
                    // Add aria-label if present for more specificity
                    if (element.getAttribute('aria-label')) {
                        roleSelector += '[aria-label="' + CSS.escape(element.getAttribute('aria-label')) + '"]';
                    }
                    
                    if (document.querySelectorAll(roleSelector).length === 1) {
                        return roleSelector;
                    }
                }

                // Priority 5: Stable data-* (short values only, avoid dynamic IDs)
                const dataAttrs = Array.from(element.attributes).filter(attr => 
                    attr.name.startsWith('data-') && 
                    !attr.name.match(/-(id|uid|key|hash|timestamp|random|index)/i) &&
                    attr.value.length < 30
                );
                
                if (dataAttrs.length > 0) {
                    const dataSelector = element.tagName.toLowerCase() + '[' + dataAttrs[0].name + '="' + CSS.escape(dataAttrs[0].value) + '"]';
                    if (document.querySelectorAll(dataSelector).length === 1) {
                        return dataSelector;
                    }
                }

                // Priority 6: Text content for interactive elements (short text only)
                if (['BUTTON', 'A'].includes(element.tagName)) {
                    const text = element.textContent.trim();
                    if (text && text.length > 2 && text.length < 30) {
                        const textSelector = element.tagName.toLowerCase() + ':contains("' + text.replace(/"/g, '\\"') + '")';
                        return textSelector;
                    }
                }

                // Priority 7: Minimal structural path (stop as soon as unique, but keep going if needed)
                const buildMinimalPath = () => {
                    const path = [];
                    let current = element;
                    let maxLevels = 10; // Increased from 4
                    let levels = 0;
                    
                    while (current && current !== document.body && levels < maxLevels) {
                        let selector = current.tagName.toLowerCase();
                        
                        // Add minimal identifying info
                        if (current.tagName === 'INPUT' && current.type) {
                            selector += '[type="' + current.type + '"]';
                        }
                        
                        const parent = current.parentElement;
                        if (parent) {
                            const siblings = Array.from(parent.children).filter(s => s.tagName === current.tagName);
                            if (siblings.length > 1) {
                                const index = siblings.indexOf(current) + 1;
                                selector += ':nth-of-type(' + index + ')';
                            }
                        }
                        
                        path.unshift(selector);
                        
                        // Test uniqueness early - stop as soon as we're unique
                        const testSelector = path.join(' > ');
                        if (document.querySelectorAll(testSelector).length === 1) {
                            return testSelector;
                        }
                        
                        current = parent;
                        levels++;
                    }
                    
                    // If we still don't have a unique selector, add more specificity
                    // Try adding nth-child to each level
                    const pathWithNth = [];
                    current = element;
                    levels = 0;
                    
                    while (current && current !== document.body && levels < maxLevels) {
                        let selector = current.tagName.toLowerCase();
                        
                        const parent = current.parentElement;
                        if (parent) {
                            const index = Array.from(parent.children).indexOf(current) + 1;
                            selector += ':nth-child(' + index + ')';
                        }
                        
                        pathWithNth.unshift(selector);
                        
                        const testSelector = pathWithNth.join(' > ');
                        if (document.querySelectorAll(testSelector).length === 1) {
                            return testSelector;
                        }
                        
                        current = parent;
                        levels++;
                    }
                    
                    return pathWithNth.join(' > ') || element.tagName.toLowerCase();
                };

                return buildMinimalPath();
            };

            // Track clicks with selector and position
            document.addEventListener('click', (e) => {
                const target = e.target;
                const rect = target.getBoundingClientRect();
                const selector = getUniqueSelector(target);
                
                send({
                    type: 'click',
                    selector: selector,
                    x: e.clientX,
                    y: e.clientY,
                    element: {
                        tagName: target.tagName,
                        id: target.id,
                        className: target.className,
                        text: target.textContent?.substring(0, 50) || ''
                    }
                });
            }, true);

            // Track input changes with debouncing
            const inputTimers = new Map();
            document.addEventListener('input', (e) => {
                const target = e.target;
                if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') {
                    const selector = getUniqueSelector(target);
                    
                    // Debounce input events
                    const eventId = 'input_' + selector;
                    if (inputTimers.has(eventId)) {
                        clearTimeout(inputTimers.get(eventId));
                    }
                    
                    inputTimers.set(eventId, setTimeout(() => {
                        send({
                            type: 'input',
                            selector: selector,
                            value: target.value,
                            eventId: eventId,
                            isUpdate: true
                        });
                        inputTimers.delete(eventId);
                    }, 500)); // Wait 500ms after last keystroke
                }
            }, true);

            // Track keyboard events
            document.addEventListener('keydown', (e) => {
                // Only track special keys and combos
                if (e.key === 'Enter' || e.key === 'Tab' || e.key === 'Escape' || 
                    e.ctrlKey || e.altKey || e.metaKey) {
                    send({
                        type: 'keypress',
                        key: e.key,
                        ctrl: e.ctrlKey,
                        alt: e.altKey,
                        shift: e.shiftKey,
                        meta: e.metaKey
                    });
                }
            }, true);

            // Track mouse movements (throttled)
            let lastMouseMove = { x: 0, y: 0, time: 0 };
            document.addEventListener('mousemove', (e) => {
                const now = Date.now();
                const distance = Math.sqrt(
                    Math.pow(e.clientX - lastMouseMove.x, 2) + 
                    Math.pow(e.clientY - lastMouseMove.y, 2)
                );
                
                // Only send if moved > 50px or > 200ms passed
                if (distance > 50 || now - lastMouseMove.time > 200) {
                    send({
                        type: 'mouseMove',
                        from: { x: lastMouseMove.x, y: lastMouseMove.y },
                        to: { x: e.clientX, y: e.clientY },
                        distance: Math.round(distance)
                    });
                    
                    lastMouseMove = { x: e.clientX, y: e.clientY, time: now };
                }
            }, true);

            // Track scrolling (throttled)
            let lastScroll = 0;
            document.addEventListener('scroll', () => {
                const now = Date.now();
                if (now - lastScroll > 250) {
                    send({
                        type: 'scroll',
                        x: window.scrollX,
                        y: window.scrollY
                    });
                    lastScroll = now;
                }
            }, true);

            // Track form submissions
            document.addEventListener('submit', (e) => {
                const form = e.target;
                const selector = getUniqueSelector(form);
                
                send({
                    type: 'formSubmit',
                    selector: selector
                });
            }, true);

            console.log('[CDP Monitor] Stealth monitoring initialized');
        })();
        `;

        // Inject script using Runtime.evaluate with isolated world
        await this.target.send("Runtime.evaluate", {
            expression: monitorScript,
            worldName: "__cdp_monitor__",
            includeCommandLineAPI: false
        });

        // Also ensure it runs on new documents
        await this.target.send("Page.addScriptToEvaluateOnNewDocument", {
            source: monitorScript,
            worldName: "__cdp_monitor__"
        });

        console.log("[CDP Event Monitor] Stealth monitor injected");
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

                // Check if there was a click on this same selector right before this input
                this.removeRedundantClickBeforeInput(existingIndex);
            } else {
                // First time seeing this eventId, add as new event
                event.sequenceId = this.capturedEvents.length;
                this.capturedEvents.push(event);
                console.log(
                    `[CDP Event Monitor] Event ${event.sequenceId} captured (eventId: ${event.eventId}): ${event.type}`,
                    event
                );

                // Check if there was a click on this same selector right before this input
                this.removeRedundantClickBeforeInput(this.capturedEvents.length - 1);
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

    /**
     * Remove redundant click event if it's immediately before an input event on the same selector
     * Type action already clicks the element, so we don't need a separate click action
     */
    removeRedundantClickBeforeInput(inputEventIndex) {
        if (inputEventIndex <= 0) return;

        const inputEvent = this.capturedEvents[inputEventIndex];
        if (inputEvent.type !== "input") return;

        // Look backwards for a click event on the same selector
        for (let i = inputEventIndex - 1; i >= 0; i--) {
            const event = this.capturedEvents[i];

            // Stop if we find another input or navigation event (different context)
            if (event.type === "input" || event.type === "navigation") {
                break;
            }

            // Check if this is a click on the same selector
            if (event.type === "click" && event.selector === inputEvent.selector) {
                console.log(`[CDP Event Monitor] Removing redundant click on ${event.selector} before input event`);
                this.capturedEvents.splice(i, 1);

                // Resequence all events after the removed one
                for (let j = i; j < this.capturedEvents.length; j++) {
                    this.capturedEvents[j].sequenceId = j;
                }
                break;
            }
        }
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
