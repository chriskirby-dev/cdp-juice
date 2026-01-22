import ChromeProtocolConnection from "./connection.js";
import Emitter from "events";
import ChromeTargets from "./targets.js";
import { launchChromeWithDebug } from "./launcher.js";
import log from "../utils/logger.js";
import syncProtocols from "./sync.js";

// Ensure protocol files are up-to-date before anything else
await syncProtocols();

export default class CDP extends Emitter {
    /**
     * Launch Chrome with debugging and return a connected CDP instance
     * @param {object} options - Launch options (port, urls, chromePath, etc.)
     * @returns {Promise<CDP>} Connected CDP instance
     */
    static async launch(options = {}) {
        const port = options.port || 9222;
        const urls = options.urls || [];

        // Launch Chrome
        launchChromeWithDebug(urls, { ...options, port });

        // Wait for Chrome to be ready
        await new Promise((r) => setTimeout(r, 1000));

        // Create and connect CDP instance
        const cdp = new CDP(port);
        await cdp.connect();

        return cdp;
    }

    /**
     * Connect to an existing Chrome instance
     * @param {object} options - Connection options (port, etc.)
     * @returns {Promise<CDP>} Connected CDP instance
     */
    static async connect(options = {}) {
        const port = options.port || 9222;
        const cdp = new CDP(port);
        await cdp.connect();
        return cdp;
    }

    /**
     * Create a new CDP client instance.
     * @param {number} port - The Chrome remote debugging port (default 9222)
     * @param {object} options - Additional options (e.g., launchExternalBrowser)
     */
    constructor(port = 9222, options = {}) {
        super();
        this.port = port;
        this.options = options;
        this._stash = [];
        this.targetHash = "";
        this.sessionEventHandler = this.handleSessionEvent.bind(this);
        this.initialize();
    }

    stash(method, ...args) {
        console.log("Stashing command", method, args);
        return new Promise((resolve, reject) => {
            this._stash.push({ method, args, resolve, reject });
        });
    }

    /**
     * Whether the client is connected to Chrome.
     * @returns {boolean}
     */
    get connected() {
        return this.connection?.connected;
    }

    /**
     * The underlying Chrome WebSocket instance.
     */
    get ws() {
        return this.connection?.socket;
    }

    /**
     * Enable a CDP domain (e.g., "Page").
     * @param {string} domain
     * @returns {Promise<any>}
     */
    enable(domain) {
        if (!this.connected) return this.stash("enable", domain);
        return this.ws.enable(domain);
    }

    /**
     * Disable a CDP domain.
     * @param {string} domain
     * @returns {Promise<any>}
     */
    disable(domain) {
        return this.ws.disable(domain);
    }

    /**
     * Open a new tab or target with the given URL.
     * @param {string} url
     * @returns {Promise<any>}
     */
    open(url) {
        if (!this.connected) return this.stash("open", url);
        return this.targets.open(url);
    }

    /**
     * Send a raw CDP command.
     * @param {string} method - e.g., "Page.navigate"
     * @param {object} params
     * @returns {Promise<any>}
     */
    async cmd(method, params) {
        if (!this.connected) return this.stash("cmd", method, params);
        return this.ws.send(method, params);
    }

    /**
     * Send a command to a specific session (for attached targets).
     * @param {string} sessionId
     * @param {string} method
     * @param {object} params
     * @returns {Promise<any>}
     */
    sendToSession(sessionId, method, params) {
        if (!this.connected) return this.stash("sendToSession", sessionId, method, params);
        return this.ws.sendToSession(sessionId, method, params);
    }

    /**
     * Make a raw HTTP request to the Chrome DevTools endpoint.
     * @param {string} path
     * @param {object} params
     * @returns {Promise<any>}
     */
    async http(path, params = {}) {
        return this.connection.http(path, params);
    }

    /**
     * Connect to Chrome and set up event listeners.
     * @returns {Promise<boolean>} True if connected, false otherwise.
     */
    async connect() {
        if (this.connected) return true;
        try {
            await this.connection.connect();
            this.connected = true;
            this.ws.on("event", (method, data) => {
                this.emit("event", method, data);
            });
            this.ws.sessionEventHandler = this.sessionEventHandler;
            await this.enable("Target");
            if (this._stash.length)
                this._stash.forEach((stashed) => {
                    stashed.resolve(this[stashed.method](...stashed.args));
                });
            this._stash = [];
            return true;
        } catch (e) {
            return false;
        }
    }

    /**
     * Handle session-scoped protocol events and route to the correct target.
     * @param {object} event
     */
    handleSessionEvent({ method, params, sessionId }) {
        const target = this.targets.findBySessionId(sessionId);
        if (target) {
            target.emit(method, params);
        } else {
            log(`[CDP] WARNING: No target found for sessionId ${sessionId}`);
        }
    }

    /**
     * Set up listeners for target lifecycle events.
     */
    setupTargetsListener() {
        this.targets.on("created", (target) => {
            this.emit("target-created", target);
        });
        this.targets.on("destroyed", (target) => {
            this.emit("target-destroyed", target);
        });
        this.targets.on("changed", (target) => {
            this.emit("target-updated", target);
        });
        this.targets.on("refresh", ({ targets, profiles }) => {
            this.emit("targets", targets);
            this.emit("profiles", profiles);
        });
    }

    /**
     * Initializes the CDP client and sets up targets and listeners.
     * Called automatically by the constructor.
     */
    async initialize() {
        this.connection = new ChromeProtocolConnection(this);
        this.targets = new ChromeTargets(this);
        this.connection.on("connected", () => this.targets.initialize());
        this.setupTargetsListener();
        this.targets.on("ready", ({ targets, profiles }) => {
            this.emit("ready", { targets, profiles });
        });
        this.emit("connected");
    }
}
