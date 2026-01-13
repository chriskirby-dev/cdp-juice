import Emitter from "events";
import ChromeWebSocket from "./websocket.js";
import { launchChromeWithDebug } from "./launcher.js";

/**
 * Helper for HTTP requests to Chrome CDP endpoints.
 * @param {string} url
 * @returns {Promise<any>}
 */
async function fetchCDP(url) {
    try {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`HTTP ERROR ${url} ${res.status}: ${res.statusText}`);
        return await res.json();
    } catch (err) {
        console.error("CDP HTTP error:", err);
        throw err;
    }
}

/**
 * Helper for launching Chrome if needed.
 * @param {object} cdp
 * @param {number} port
 */
async function ensureChromeLaunched(cdp, port) {
    if (cdp.options?.launchExternalBrowser) {
        launchChromeWithDebug([], { port });
        await new Promise((r) => setTimeout(r, 1500));
    }
}

/**
 * Chrome DevTools Protocol connection manager.
 * Handles WebSocket connection, Chrome launching, and endpoint requests.
 */
export default class ChromeProtocolConnection extends Emitter {
    /**
     * @type {object|null}
     */
    version = null;

    /**
     * @param {object} cdp - CDP instance/config
     * @param {number} port - Debugging port
     * @param {string} host - Host address
     */
    constructor(cdp, port, host = "127.0.0.1") {
        super();
        this.cdp = cdp;
        this.port = cdp.port;
        this.host = host;
        this.socket = null;
        this.connected = false;
    }

    /**
     * Connects to Chrome CDP WebSocket.
     * @returns {Promise<ChromeWebSocket|false>}
     */
    async connect() {
        try {
            await this.waitForCDP(5000);
            this.webSocketDebuggerUrl = this.version.webSocketDebuggerUrl;
        } catch (e) {
            console.error("Failed to connect to CDP:", e);
            return false;
        }
        console.log("CDP WebSocket URL:", this.webSocketDebuggerUrl);

        return new Promise((resolve, reject) => {
            const ws = new ChromeWebSocket(this.webSocketDebuggerUrl);
            ws.on("open", () => {
                this.socket = ws;
                this.connected = true;
                if (this.cdp && this.cdp.sessionEventHandler) {
                    ws.sessionEventHandler = this.cdp.sessionEventHandler;
                }
                this.emit("connected");
                resolve(ws);
            });
            ws.on("error", (err) => {
                console.error("WebSocket error:", err);
                reject(err);
            });
        });
    }

    /**
     * Makes a HTTP request to a CDP endpoint.
     * @param {string} path
     * @param {object} params
     * @returns {Promise<any>}
     */
    async http(path, params = {}) {
        const url =
            `http://${this.host}:${this.port}/json/${path}` +
            (Object.keys(params).length ? `?${new URLSearchParams(params)}` : "");
        return await fetchCDP(url);
    }

    /**
     * Waits for Chrome CDP endpoint to be ready, launches Chrome if needed.
     * @param {number} timeout
     * @returns {Promise<boolean>}
     */
    async waitForCDP(timeout = 5000) {
        const start = Date.now();
        let chromeLaunched = false;
        while (Date.now() - start < timeout) {
            try {
                const url = `http://${this.host}:${this.port}/json/version`;
                this.version = await fetchCDP(url);
                return true;
            } catch (err) {
                if (!chromeLaunched) {
                    await ensureChromeLaunched(this.cdp, this.port);
                    chromeLaunched = true;
                }
                await new Promise((r) => setTimeout(r, 100));
            }
        }
        throw new Error("Chrome CDP did not become ready");
    }

    /**
     * Initializes the connection (placeholder).
     */
    async initialize() {
        // Optionally implement connection initialization logic here.
    }
}
// ...existing code from Connection.js...
