// ...existing code from Targets.js...
import Emitter from "events";
import { ProfileWatcher } from "../utils/detector.js";
import ChromeWebSocket from "./websocket.js";
import ChromeTarget from "./target.js";

export default class ChromeTargets extends Emitter {
    static Target = ChromeTarget;

    constructor(cdp) {
        super();
        this.cdp = cdp;
        this.history = [];
        this.list = new Map();
        this.active = new Map();
        this.profileWatcher = new ProfileWatcher();
    }

    clear() {
        this.list.clear();
    }

    get(id) {
        return this.list.get(id);
    }

    findBySessionId(sessionId) {
        // Search through all targets to find one with matching sessionId
        for (const target of this.list.values()) {
            if (target.sessionId === sessionId) {
                return target;
            }
        }
        return null;
    }

    set(id, target) {
        this.list.set(id, target);
    }

    values() {
        return this.list.values();
    }

    delete(id) {
        this.list.delete(id);
    }

    all() {
        return Array.from(this.list.values());
    }

    /**
     * Returns targets organized in a hierarchical structure where children are nested under their parents.
     * Since children are now automatically populated in Target instances, this just returns root targets.
     * @returns {Array} Array of root targets with nested children
     */
    compile() {
        const targets = Array.from(this.list.values());
        const rootTargets = [];

        console.log(`[Targets] Compiling ${targets.length} total targets`);

        // Filter for root targets (those without parents)
        for (const target of targets) {
            if (!target.openerTargetId && !target.parentFrameId) {
                rootTargets.push(target);
            }
        }

        console.log(`[Targets] Compiled into ${rootTargets.length} root targets`);
        return rootTargets;
    }

    activate(target) {
        if (typeof target === "string") target = this.get(target);
        const active = new ChromeTarget({ cdp: this.cdp, target });
        this.active.set(active.id, active);
    }

    deactivate(target) {
        if (typeof target === "string") target = this.get(target);
        this.active.delete(target.id);
    }

    async find(filter, timeout = 5000) {
        let found = false;
        while (!found && timeout > 0) {
            for (const target of this.list.values()) {
                if (filter(target)) return target;
            }
            await new Promise((r) => setTimeout(r, 100));
            timeout -= 100;
            this.refresh();
        }
        return null;
    }

    async refresh() {
        let targets;

        // Use WebSocket if connected, otherwise fall back to HTTP
        const result = await this.cdp.cmd("Target.getTargets", {});
        targets = result.targetInfos || [];

        console.log(
            `[Targets] Refresh found ${targets.length} targets:`,
            targets.map((t) => `${t.type}: ${t.url}`)
        );

        // Keep track of which targets still exist
        const currentTargetIds = new Set();

        for (let t of targets) {
            const targetId = t.targetId || t.id;
            currentTargetIds.add(targetId);

            const existingTarget = this.list.get(targetId);

            if (existingTarget) {
                // Update existing target's properties instead of creating new one
                console.log(`[Targets] Updating existing target ${targetId}`);
                existingTarget.title = t.title;
                existingTarget.url = t.url;
                existingTarget.type = t.type;
                existingTarget.webSocketDebuggerUrl = t.webSocketDebuggerUrl;
                existingTarget.openerTargetId = t.openerTargetId;
                existingTarget.parentFrameId = t.parentFrameId;
                // sessionId and eventMonitor are automatically preserved!
            } else {
                // Create new target only if it doesn't exist
                console.log(`[Targets] Creating new target ${targetId}`);
                const target = new ChromeTarget({
                    cdp: this.cdp,
                    target: {
                        id: targetId,
                        title: t.title,
                        url: t.url,
                        type: t.type,
                        webSocketDebuggerUrl: t.webSocketDebuggerUrl,
                        openerTargetId: t.openerTargetId,
                        parentFrameId: t.parentFrameId
                    },
                    url: t.url
                });
                this.set(target.id, target);
            }
        }

        // Remove targets that no longer exist
        for (const [targetId, target] of this.list.entries()) {
            if (!currentTargetIds.has(targetId)) {
                console.log(`[Targets] Removing target ${targetId} (no longer exists)`);
                this.delete(targetId);
            }
        }

        // Second pass: establish parent-child relationships
        for (let target of this.list.values()) {
            if (target.openerTargetId || target.parentFrameId) {
                const parentId = target.openerTargetId || target.parentFrameId;
                const parent = this.get(parentId);
                if (parent && typeof parent.addChild === "function") {
                    parent.addChild(target);
                }
            }
        }

        const compiled = this.compile();
        console.log(`[Targets] Compiled ${compiled.length} root targets`);

        // Convert ChromeTarget instances to plain objects for IPC serialization
        // toJson() now handles children recursively
        const serialized = compiled.map((target) => target.toJson());

        this.emit("refresh", { targets: serialized, profiles: this.profiles });
        return { targets: compiled, profiles: this.profiles };
    }

    async open({ url, userDir }) {
        const { targetId } = await this.cdp.ws.cmd("Target.createTarget", { url });
        console.log("Opened", targetId);
        const target = await this.find((t) => t.id === targetId);
        console.log(target);
        return target;
    }

    /**
     * Creates a new browser context (like an incognito window with isolated session)
     * @param {object} options - Browser context options
     * @param {boolean} options.disposeOnDetach - If true, context is destroyed when connection closes (temporary session)
     * @param {string} options.proxyServer - Optional proxy server
     * @param {string} options.proxyBypassList - Optional proxy bypass list
     * @returns {Promise<string>} Browser context ID
     */
    async createBrowserContext(options = {}) {
        const { disposeOnDetach = true, proxyServer, proxyBypassList } = options;

        const params = { disposeOnDetach };
        if (proxyServer) params.proxyServer = proxyServer;
        if (proxyBypassList) params.proxyBypassList = proxyBypassList;

        const result = await this.cdp.cmd("Target.createBrowserContext", params);
        console.log("Created browser context:", result.browserContextId);
        return result.browserContextId;
    }

    /**
     * Disposes (removes) a browser context
     * @param {string} browserContextId - The browser context ID to dispose
     * @returns {Promise<void>}
     */
    async disposeBrowserContext(browserContextId) {
        console.log("Disposing browser context:", browserContextId);
        await this.cdp.cmd("Target.disposeBrowserContext", { browserContextId });
    }

    /**
     * Gets all browser contexts
     * @returns {Promise<Array<string>>} Array of browser context IDs
     */
    async getBrowserContexts() {
        const result = await this.cdp.cmd("Target.getBrowserContexts");
        return result.browserContextIds || [];
    }

    /**
     * Opens a URL in a specific browser context (isolated session)
     * @param {string} url - URL to open
     * @param {string} browserContextId - Optional: browser context ID (creates new temp context if not provided)
     * @param {object} options - Additional options
     * @returns {Promise<object>} Target object with contextId
     */
    async openInContext(url, browserContextId = null, options = {}) {
        // Create a temporary context if none provided
        if (!browserContextId) {
            browserContextId = await this.createBrowserContext({
                disposeOnDetach: options.temporary !== false
            });
        }

        const { targetId } = await this.cdp.cmd("Target.createTarget", {
            url,
            browserContextId,
            ...options
        });

        console.log(`Opened ${url} in context ${browserContextId}`);
        const target = await this.find((t) => t.id === targetId);

        // Attach the context ID to the target for later reference
        target.browserContextId = browserContextId;

        return target;
    }

    /**
     * Opens multiple URLs from profile history as debuggable targets
     * @param {Array<string>} urls - Array of URLs to open
     * @returns {Promise<Array>} Array of opened targets
     */
    async openFromHistory(urls) {
        const targets = [];
        for (const url of urls) {
            try {
                const target = await this.open(url);
                targets.push(target);
            } catch (error) {
                console.error(`Failed to open ${url}:`, error);
            }
        }
        return targets;
    }

    /**
     * Recreates windows from a profile's recent history
     * @param {object} profile - Profile object from ProfileWatcher
     * @param {number} limit - Maximum number of URLs to open (default 5)
     * @returns {Promise<Array>} Array of opened targets
     */
    async recreateFromProfile(profile, limit = 5) {
        console.log(`Recreating windows from profile: ${profile.profileName}`);
        const urls = profile.recent.slice(0, limit).map((r) => r.url);
        return this.openFromHistory(urls);
    }

    listen() {
        this.cdp.ws.hook("Target.targetCreated", (params) => {
            console.log(`Target created: ${JSON.stringify(params.targetInfo)}`);
            const targetInfo = params.targetInfo;

            // Wrap the target info in a ChromeTarget instance
            const target = new ChromeTarget({
                cdp: this.cdp,
                target: {
                    id: targetInfo.targetId,
                    title: targetInfo.title,
                    url: targetInfo.url,
                    type: targetInfo.type,
                    webSocketDebuggerUrl: targetInfo.webSocketDebuggerUrl,
                    openerTargetId: targetInfo.openerTargetId,
                    parentFrameId: targetInfo.parentFrameId
                },
                url: targetInfo.url
            });

            // Store the ChromeTarget instance
            this.set(targetInfo.targetId, target);

            // If this target has a parent, add it as a child
            if (targetInfo.openerTargetId || targetInfo.parentFrameId) {
                const parentId = targetInfo.openerTargetId || targetInfo.parentFrameId;
                const parent = this.get(parentId);
                console.log(`[Targets] Target ${targetInfo.targetId} (${targetInfo.type}) has parent ${parentId}`);
                if (parent && typeof parent.addChild === "function") {
                    console.log(`[Targets] Adding ${targetInfo.targetId} as child to parent ${parentId}`);
                    parent.addChild(target);
                } else {
                    console.warn(`[Targets] Parent ${parentId} not found or doesn't have addChild method`);
                }
            }

            // Emit for all page-type targets (both root and children)
            if (targetInfo.type === "page") {
                console.log(
                    `[Targets] New page target created: ${targetInfo.targetId}, has parent: ${!!(
                        targetInfo.openerTargetId || targetInfo.parentFrameId
                    )}`
                );
                this.emit("created", target);
                // Don't emit full refresh for child pages to avoid clutter, parent will get children-updated
            }
        });

        this.cdp.ws.hook("Target.targetDestroyed", (params) => {
            console.log(`Target destroyed: ${JSON.stringify(params)}`);
            const target = this.get(params.targetId);
            if (target) {
                // Remove from parent's children if it has a parent
                if (target.openerTargetId || target.parentFrameId) {
                    const parentId = target.openerTargetId || target.parentFrameId;
                    const parent = this.get(parentId);
                    if (parent && typeof parent.removeChild === "function") {
                        parent.removeChild(params.targetId);
                    }
                }

                this.delete(params.targetId);

                // Only emit refresh for page-type targets
                if (target.type === "page") {
                    this.emit("destroyed", target);
                    const compiled = this.compile();
                    const serialized = compiled.map((t) => t.toJson());
                    this.emit("refresh", { targets: serialized });
                }
            }
        });

        this.cdp.ws.hook("Target.targetInfoChanged", (params) => {
            // Only process page-type targets, ignore iframes and other types
            if (params.targetInfo.type !== "page") {
                //  console.log(`Ignoring non-page target: ${params.targetInfo.type} - ${params.targetInfo.url}`);
                //  return;
            }

            console.log(`[Targets] Target info changed:`, params.targetInfo);
            const target = this.get(params.targetInfo.targetId);
            if (target) {
                console.log(
                    `[Targets] Updating target ${params.targetInfo.targetId}: ${target.url} -> ${params.targetInfo.url}`
                );
                target.title = params.targetInfo.title;
                target.url = params.targetInfo.url;
                target.type = params.targetInfo.type;

                // Emit events for UI update
                this.emit("changed", target);
                this.cdp.emit("target-updated", params.targetInfo);

                const compiled = this.compile();
                const serialized = compiled.map((t) => t.toJson());
                this.emit("refresh", { targets: serialized });
            } else {
                console.log(`[Targets] Target not found in list: ${params.targetInfo.targetId}`);
            }
        });

        this.cdp.cmd("Target.setDiscoverTargets", { discover: true });
    }

    async connect() {}

    async initialize() {
        console.log("Targets Initializing...");

        this.profileWatcher.on("changed", async (profile) => {
            console.log("Profile Changed", profile);
            for (const p of this.profiles) {
                if (p.id === profile.id) {
                    Object.assign(p, profile);
                    break;
                }
            }
            //this.profiles = profiles;
            this.emit("profiles", this.profiles);
        });
        this.profiles = await this.profileWatcher.start();
        const { targets, profiles } = await this.refresh();
        this.listen();
        console.log("Targets Ready.");
        // Serialize targets for the ready event - toJson() handles children recursively
        const serialized = targets.map((t) => t.toJson());
        this.emit("ready", { targets: serialized, profiles });
    }
}
// ...existing code from Targets.js...
