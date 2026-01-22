import Emitter from "events";
import { discoverBrowserState } from "../utils/detector.js";
import ChromeWebSocket from "./websocket.js";
import EventMonitor from "../input/recorder.js";
import InputSimulator from "../input/simulator.js";

export default class ChromeTarget extends Emitter {
    #private = {};

    _deviceMetrics = { width: 1280, height: 800, deviceScaleFactor: 0, mobile: false };

    constructor({ cdp, target, url }) {
        super();
        this.cdp = cdp;
        this.id = target.id;
        this.title = target.title;
        this.url = target.url;
        this.type = target.type;
        this.webSocketDebuggerUrl = target.webSocketDebuggerUrl;
        this.openerTargetId = target.openerTargetId;
        this.parentFrameId = target.parentFrameId;
        this.children = [];
        this.monitor = null;
        this.simulator = null;
        this.controlPanelClient = null;
        this.sessionId = null;
        this.ws = null;
        this.connected = false;
        this.initialize();
    }

    set width(value) {
        this._deviceMetrics.width = value;
        return this.setDeviceMetrics();
    }

    get width() {
        return this._deviceMetrics.width;
    }

    set height(value) {
        this._deviceMetrics.height = value;
        return this.setDeviceMetrics();
    }

    get height() {
        return this._deviceMetrics.height;
    }

    setDeviceMetrics(deviceMetrics) {
        if (deviceMetrics) {
            this._deviceMetrics = { ...this._deviceMetrics, ...deviceMetrics };
        }
        return this.send("Emulation.setDeviceMetricsOverride", this._deviceMetrics);
    }

    setUrl(url) {
        this.url = url;
        this.send("Page.navigate", { url });
    }

    /**
     * Initialize the target - lazy load connection
     */
    initialize() {
        // Targets don't connect immediately - they connect on demand
        console.log(`[Target ${this.id}] Initialized`);
    }

    /**
     * Connect to this target via WebSocket (if it has its own debugger URL)
     */
    async connect() {
        if (this.connected) return true;

        if (this.webSocketDebuggerUrl) {
            console.log(`[Target ${this.id}] Connecting to ${this.webSocketDebuggerUrl}`);
            this.ws = new ChromeWebSocket(this.webSocketDebuggerUrl);

            await new Promise((resolve, reject) => {
                const timeout = setTimeout(() => reject(new Error("Connection timeout")), 5000);
                this.ws.on("open", () => {
                    clearTimeout(timeout);
                    this.connected = true;
                    resolve();
                });
                this.ws.on("error", (err) => {
                    clearTimeout(timeout);
                    reject(err);
                });
            });

            // Forward events from target WebSocket
            this.ws.on("event", (method, data) => {
                this.emit(method, data.params);
            });

            console.log(`[Target ${this.id}] Connected`);
        } else {
            // Use main CDP connection with session
            this.connected = true;
            console.log(`[Target ${this.id}] Using main CDP connection`);
        }

        return true;
    }

    /**
     * Activate this target (brings it to foreground)
     */
    async activate() {
        await this.cdp.cmd("Target.activateTarget", { targetId: this.id });
        console.log(`[Target ${this.id}] Activated`);
    }

    /**
     * Send a CDP command
     */
    async send(method, params = {}) {
        if (this.ws && this.connected) {
            // Use target-specific WebSocket if available
            return this.ws.send(method, params);
        } else if (this.sessionId) {
            // Use session if attached
            return this.cdp.ws.sendToSession(this.sessionId, method, params);
        } else {
            // Attach session first
            const { sessionId } = await this.cdp.cmd("Target.attachToTarget", {
                targetId: this.id,
                flatten: true
            });
            this.sessionId = sessionId;
            return this.cdp.ws.sendToSession(sessionId, method, params);
        }
    }

    /**
     * Enable a CDP domain
     */
    async enable(domain) {
        return this.send(`${domain}.enable`);
    }

    /**
     * Evaluate JavaScript in the target
     */
    async eval(expression) {
        return this.send("Runtime.evaluate", {
            expression,
            returnByValue: true
        });
    }

    /**
     * Navigate to a URL
     */
    async navigate(url) {
        return this.send("Page.navigate", { url });
    }

    /**
     * Listen for CDP events from this target
     */
    on(event, handler) {
        if (this.ws) {
            this.ws.on(event, handler);
        } else {
            super.on(event, handler);
        }
    }

    /**
     * Remove event listener
     */
    off(event, handler) {
        if (this.ws) {
            this.ws.off(event, handler);
        } else {
            super.off(event, handler);
        }
    }

    /**
     * Navigate to a URL
     */
    async navigate(url) {
        await this.send("Page.navigate", { url });
        console.log(`[Target ${this.id}] Navigated to ${url}`);
    }

    /**
     * Navigate back in history
     */
    async back() {
        const history = await this.send("Page.getNavigationHistory");
        if (history.currentIndex > 0) {
            const entryId = history.entries[history.currentIndex - 1].id;
            await this.send("Page.navigateToHistoryEntry", { entryId });
            console.log(`[Target ${this.id}] Navigated back`);
        }
    }

    /**
     * Navigate forward in history
     */
    async forward() {
        const history = await this.send("Page.getNavigationHistory");
        if (history.currentIndex < history.entries.length - 1) {
            const entryId = history.entries[history.currentIndex + 1].id;
            await this.send("Page.navigateToHistoryEntry", { entryId });
            console.log(`[Target ${this.id}] Navigated forward`);
        }
    }

    /**
     * Reload the page
     */
    async reload(ignoreCache = false) {
        await this.send("Page.reload", { ignoreCache });
        console.log(`[Target ${this.id}] Reloaded${ignoreCache ? " (cache ignored)" : ""}`);
    }

    /**
     * Stop page loading
     */
    async stop() {
        await this.send("Page.stopLoading");
        console.log(`[Target ${this.id}] Stopped loading`);
    }

    /**
     * Get current URL
     */
    getUrl() {
        return this.url;
    }

    /**
     * Get current title
     */
    getTitle() {
        return this.title;
    }

    /**
     * Get target type (page, iframe, worker, etc.)
     */
    getType() {
        return this.type;
    }

    /**
     * Check if this target has children
     */
    hasChildren() {
        return this.children.length > 0;
    }

    /**
     * Get all child targets
     */
    getChildren() {
        return this.children;
    }

    /**
     * Get child targets filtered by type
     */
    getChildrenByType(type) {
        return this.children.filter((child) => child.type === type);
    }

    /**
     * Get all iframe children
     */
    getIframes() {
        return this.getChildrenByType("iframe");
    }

    /**
     * Get all popup/window children
     */
    getPopups() {
        return this.children.filter((child) => child.type === "page" && child.openerTargetId === this.id);
    }

    /**
     * Find child by URL pattern
     */
    findChildByUrl(urlPattern) {
        const regex = typeof urlPattern === "string" ? new RegExp(urlPattern) : urlPattern;
        return this.children.find((child) => regex.test(child.url));
    }

    /**
     * Find child by title pattern
     */
    findChildByTitle(titlePattern) {
        const regex = typeof titlePattern === "string" ? new RegExp(titlePattern) : titlePattern;
        return this.children.find((child) => regex.test(child.title));
    }

    /**
     * Close this target
     */
    async close() {
        await this.cdp.cmd("Target.closeTarget", { targetId: this.id });
        console.log(`[Target ${this.id}] Closed`);
    }

    /**
     * Get frame tree (for iframes)
     */
    async getFrameTree() {
        const result = await this.send("Page.getFrameTree");
        return result.frameTree;
    }

    /**
     * Get all frames in a flat array
     */
    async getFrames() {
        const frameTree = await this.getFrameTree();
        const frames = [];

        function collectFrames(frame) {
            frames.push(frame);
            if (frame.childFrames) {
                frame.childFrames.forEach(collectFrames);
            }
        }

        collectFrames(frameTree.frame);
        return frames;
    }

    /**
     * Evaluate JavaScript in the page context
     */
    async eval(expression, returnByValue = true) {
        const result = await this.send("Runtime.evaluate", { expression, returnByValue });
        if (result.exceptionDetails) {
            throw new Error(result.exceptionDetails.text || "Evaluation error");
        }
        return result.result.value;
    }

    /**
     * Set the control panel WebSocket client for this target
     * @param {WebSocket} client - The WebSocket client connection
     */
    setControlPanelClient(client) {
        this.controlPanelClient = client;
        console.log(`[Target ${this.id}] Control panel client connected, readyState: ${client.readyState}`);

        // Send initial connection confirmation
        const message = {
            type: "target-ready",
            targetId: this.id,
            url: this.url,
            title: this.title
        };
        console.log(`[Target ${this.id}] Sending target-ready message:`, message);

        if (client.readyState === 1) {
            client.send(JSON.stringify(message));
            console.log(`[Target ${this.id}] target-ready message sent successfully`);
        } else {
            console.warn(
                `[Target ${this.id}] WebSocket not in OPEN state (readyState=${client.readyState}), message not sent`
            );
        }
    }

    /**
     * Start recording user interactions
     */
    async startRecording() {
        if (!this.monitor) {
            this.monitor = new EventMonitor(this);
        }
        await this.monitor.start();
        console.log(`[Target ${this.id}] Started recording`);
    }

    /**
     * Stop recording and convert events to actions
     */
    async stopRecording() {
        if (!this.monitor) {
            console.warn(`[Target ${this.id}] No monitor instance, cannot stop recording`);
            return [];
        }

        const events = await this.monitor.stop();
        console.log(`[Target ${this.id}] Stopped recording, captured ${events.length} events`);

        // Convert events to actions
        const actions = this.eventsToActions(events);
        console.log(`[Target ${this.id}] Converted to ${actions.length} actions`);

        return actions;
    }

    /**
     * Convert raw events to workflow actions
     */
    eventsToActions(events) {
        const actions = [];

        for (let i = 0; i < events.length; i++) {
            const event = events[i];
            const prevEvent = i > 0 ? events[i - 1] : null;

            // Calculate wait time (delay since previous event)
            const wait = prevEvent ? Math.round(event.timestamp - prevEvent.timestamp) : 0;

            switch (event.type) {
                case "navigation":
                case "pageLoadStart":
                    // Only add navigation if it's a meaningful URL change
                    if (event.url && event.url !== "about:blank" && event.url !== "about:srcdoc") {
                        actions.push({
                            type: "navigate",
                            url: event.url,
                            wait: wait > 100 ? wait : 0, // Only add wait if significant
                            waitForLoad: true
                        });
                    }
                    break;

                case "click":
                    if (event.selector) {
                        actions.push({
                            type: "click",
                            selector: event.selector,
                            wait: wait > 100 ? wait : 0,
                            x: event.x,
                            y: event.y
                        });
                    }
                    break;

                case "input":
                    if (event.selector && event.value) {
                        actions.push({
                            type: "type",
                            selector: event.selector,
                            text: event.value,
                            wait: wait > 100 ? wait : 0
                        });
                    }
                    break;

                case "keypress":
                    actions.push({
                        type: "pressKey",
                        key: event.key,
                        modifiers: {
                            ctrl: event.ctrl || false,
                            alt: event.alt || false,
                            shift: event.shift || false,
                            meta: event.meta || false
                        },
                        wait: wait > 100 ? wait : 0
                    });
                    break;

                case "mouseMove":
                    // Only record significant mouse moves (> 50px)
                    if (event.distance && event.distance > 50) {
                        actions.push({
                            type: "mouseMove",
                            x: event.to.x,
                            y: event.to.y,
                            wait: wait > 100 ? wait : 0
                        });
                    }
                    break;

                case "scroll":
                    actions.push({
                        type: "scroll",
                        x: event.x,
                        y: event.y,
                        wait: wait > 100 ? wait : 0
                    });
                    break;

                case "formSubmit":
                    if (event.selector) {
                        actions.push({
                            type: "click",
                            selector: event.selector,
                            wait: wait > 100 ? wait : 0,
                            description: "Form submit"
                        });
                    }
                    break;

                // Skip pageLoadComplete and other meta events
                case "pageLoadComplete":
                    // Add a wait action if there's a delay after page load
                    if (wait > 500) {
                        actions.push({
                            type: "wait",
                            duration: wait,
                            description: "Wait after page load"
                        });
                    }
                    break;
            }
        }

        return actions;
    }

    /**
     * Get or create the input simulator for this target
     */
    async getSimulator() {
        if (!this.simulator) {
            this.simulator = new InputSimulator(this);
            await this.simulator.initialize();
        }
        return this.simulator;
    }

    /**
     * Replay actions using the simulator
     */
    async replayActions(actions, speed = 1) {
        if (!this.simulator) {
            this.simulator = new InputSimulator(this);
        }

        console.log(`[Target ${this.id}] Replaying ${actions.length} actions at ${speed}x speed`);

        for (let i = 0; i < actions.length; i++) {
            const action = actions[i];

            try {
                // Apply wait if specified
                if (action.wait) {
                    await this.simulator.wait(action.wait / speed);
                }

                switch (action.type) {
                    case "navigate":
                        console.log(`  [${i + 1}] Navigate: ${action.url}`);
                        await this.send("Page.navigate", { url: action.url });
                        if (action.waitForLoad) {
                            await new Promise((resolve) => {
                                const handler = () => {
                                    this.off("Page.loadEventFired", handler);
                                    resolve();
                                };
                                this.on("Page.loadEventFired", handler);
                            });
                        }
                        break;

                    case "click":
                        console.log(`  [${i + 1}] Click: ${action.selector || `(${action.x}, ${action.y})`}`);
                        if (action.selector) {
                            await this.simulator.clickElement(action.selector);
                        } else if (action.x !== undefined && action.y !== undefined) {
                            await this.simulator.click(action.x, action.y);
                        }
                        break;

                    case "type":
                        console.log(`  [${i + 1}] Type: ${action.selector}`);
                        await this.simulator.fillInput(action.selector, action.text);
                        break;

                    case "pressKey":
                        console.log(`  [${i + 1}] Press Key: ${action.key}`);
                        await this.simulator.pressKey(action.key, { modifiers: action.modifiers });
                        break;

                    case "mouseMove":
                        console.log(`  [${i + 1}] Mouse Move: (${action.x}, ${action.y})`);
                        await this.simulator.moveMouse(action.x, action.y);
                        break;

                    case "scroll":
                        console.log(`  [${i + 1}] Scroll: (${action.x}, ${action.y})`);
                        await this.simulator.scroll(action.x, action.y);
                        break;

                    case "wait":
                        console.log(`  [${i + 1}] Wait: ${action.duration}ms`);
                        await this.simulator.wait(action.duration / speed);
                        break;

                    default:
                        console.warn(`  [${i + 1}] Unknown action type: ${action.type}`);
                }
            } catch (error) {
                console.error(`  [${i + 1}] Error replaying action:`, error.message);
            }
        }

        console.log(`[Target ${this.id}] Replay complete`);
    }

    /**
     * Add child target (for iframes, popups, etc.)
     */
    addChild(child) {
        if (!this.children.includes(child)) {
            this.children.push(child);
            console.log(`[Target ${this.id}] Added child ${child.id}`);
        }
    }

    /**
     * Convert target to JSON for serialization
     */
    toJson() {
        return {
            targetId: this.id,
            type: this.type,
            title: this.title,
            url: this.url,
            webSocketDebuggerUrl: this.webSocketDebuggerUrl,
            children: this.children.map((child) => child.toJson())
        };
    }
}
