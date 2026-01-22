import WebSocket from "ws";

class ChromeProtocolDomain {
    constructor(name, ws) {
        this.name = name;
        this.ws = ws;
    }
    enable() {
        return this.ws.enable(this.name);
    }
    disable() {
        return this.ws.disable(this.name);
    }
    hook(action, callback) {
        return this.ws.hook(`${this.name}.${action}`, callback);
    }
    cmd(command, params = {}) {
        return this.ws.send(`${this.name}.${command}`, params);
    }
}

export default class ChromeWebSocket extends WebSocket {
    constructor(webSocketDebuggerUrl) {
        super(webSocketDebuggerUrl);
        this.enabledDomains = new Map();
        this.messagePromises = new Map();
        this.hooks = new Map();
        this.commandId = 0;
        this.sessionEventHandler = null;

        this.on("message", (message) => this.#onMessage(message));
        this.on("close", () => this.#onClose());
        this.on("error", (error) => this.#onError(error));
        this.on("open", () => this.#onOpen());
    }

    enable(domain) {
        if (this.enabledDomains.has(domain)) return Promise.resolve(this.enabledDomains.get(domain));
        return this.send(`${domain}.enable`).then(() => {
            this.enabledDomains.set(domain, new ChromeProtocolDomain(domain, this));
            return domain;
        });
    }

    disable(domain) {
        if (!this.enabledDomains.has(domain)) return Promise.resolve();
        return this.send(`${domain}.disable`).then(() => {
            this.enabledDomains.delete(domain);
            return true;
        });
    }

    send(method, params = {}) {
        const id = this.commandId++;
        const message = { id, method, params };
        super.send(JSON.stringify(message));
        return new Promise((resolve, reject) => {
            this.messagePromises.set(id, { resolve, message, reject });
        });
    }

    cmd(method, params) {
        return this.send(method, params);
    }

    sendToSession(sessionId, method, params = {}) {
        const id = this.commandId++;
        const message = { id, sessionId, method, params };
        super.send(JSON.stringify(message));
        return new Promise((resolve, reject) => {
            this.messagePromises.set(id, { resolve, message, reject });
        });
    }

    hook(eventName, callback) {
        if (!this.hooks.has(eventName)) this.hooks.set(eventName, []);
        this.hooks.get(eventName).push(callback);
    }

    unhook(eventName, callback) {
        if (!this.hooks.has(eventName)) return;
        const hooks = this.hooks.get(eventName);
        const index = hooks.indexOf(callback);
        if (index !== -1) hooks.splice(index, 1);
    }

    #onResponse(id, result, error) {
        const req = this.messagePromises.get(id);
        if (!req) return;
        if (error) {
            if (req.reject) req.reject({ request: req, error });
            this.messagePromises.delete(id);
            return;
        }
        if (req.message) {
            result.method = req.message.method;
            result.request = req.message;
        }
        if (req.resolve) {
            req.resolve(result);
            this.messagePromises.delete(id);
        }
    }

    #onEvent(method, params) {
        this.emit("event", method, { method, params });
        const [domain, action] = method.split(".");
        const paths = [method, domain, `${domain}.*`, `*`, `*.${action}`];
        for (const path of paths) {
            if (this.hooks.has(path)) {
                this.hooks.get(path).forEach((cb) => cb(params));
            }
        }
    }

    #onMessage(data) {
        let message;
        try {
            message = JSON.parse(data.toString());
        } catch (err) {
            console.error("WebSocket message parse error:", err);
            return;
        }
        const { id, method, params, result, error, sessionId } = message;
        if (error) {
            this.#onResponse(id, null, error);
            return;
        }
        if (id !== undefined) {
            this.#onResponse(id, result);
        } else {
            if (sessionId && this.sessionEventHandler) {
                this.sessionEventHandler({ method, params, sessionId });
                return;
            }
            this.#onEvent(method, params);
        }
    }

    #onClose() {
        // underlying WebSocket already emits 'close'; avoid re-emitting to prevent recursion
        // place for cleanup logic if needed in future
    }

    #onError(error) {
        // underlying WebSocket already emits 'error'; avoid re-emitting to prevent recursion
        // could log or transform the error here if desired
    }

    #onOpen() {
        // underlying WebSocket already emits 'open'; avoid re-emitting to prevent recursion
        // initialization logic after open can be added here
    }
}
