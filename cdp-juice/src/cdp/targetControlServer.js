// ...existing code from TargetControlServer.js...
import { WebSocketServer } from "ws";
import log from "../utils/logger.js";

export default class TargetControlServer {
    constructor(cdp, port = 3300) {
        this.cdp = cdp;
        this.port = port;
        this.clients = new Map();
        this.targetConnections = new Map();
        this.initialize();
    }

    initialize() {
        this.wss = new WebSocketServer({ port: this.port });

        this.wss.on("connection", (ws) => {
            log("[TargetControlServer] Control panel client connected");

            ws.on("message", async (data) => {
                try {
                    const msg = JSON.parse(data.toString());
                    await this.handleMessage(ws, msg);
                } catch (err) {
                    console.error("Error handling message:", err);
                    ws.send(JSON.stringify({ type: "error", error: err.message }));
                }
            });

            ws.on("close", () => {
                // Clean up client connections
                for (let [targetId, client] of this.targetConnections.entries()) {
                    if (client === ws) {
                        // Disconnect the control panel from the target instance
                        const target = this.cdp.targets.get(targetId);
                        if (target && typeof target.disconnectControlPanel === "function") {
                            target.disconnectControlPanel();
                        }
                        this.targetConnections.delete(targetId);
                    }
                }
            });
        });

        log(`[TargetControlServer] Target Control WebSocket server running on port ${this.port}`);
    }

    async handleMessage(ws, msg) {
        log(`[TargetControlServer] Control message: ${msg.type}`);

        switch (msg.type) {
            case "get-targets":
                await this.getTargets(ws);
                break;

            case "connectTarget":
                await this.connectTarget(ws, msg.targetId);
                break;

            case "get-children":
                await this.getChildren(ws, msg.targetId);
                break;

            case "start-recording":
                await this.startRecording(msg.targetId);
                break;

            case "stop-recording":
                await this.stopRecording(ws, msg.targetId);
                break;

            case "replay-actions":
                await this.replayActions(msg.targetId, msg.actions, msg.speed);
                break;

            case "preload:list":
                await this.listPreloads(ws, msg.targetId);
                break;

            case "preload:add":
                await this.addPreload(ws, msg.targetId, msg.source, msg.identifier);
                break;

            case "preload:remove":
                await this.removePreload(ws, msg.targetId, msg.id);
                break;

            case "inject-script":
                await this.injectScript(msg.targetId, msg.script);
                break;

            case "evaluate":
                await this.evaluate(ws, msg.targetId, msg.expression);
                break;
        }
    }

    async getTargets(ws) {
        try {
            const targets = Array.from(this.cdp.targets.list.values()).map((target) => ({
                targetId: target.id,
                id: target.id,
                type: target.type,
                title: target.title,
                url: target.url,
                webSocketDebuggerUrl: target.webSocketDebuggerUrl
            }));

            ws.send(
                JSON.stringify({
                    type: "targets-list",
                    targets: targets
                })
            );
        } catch (err) {
            console.error("[TargetControlServer] Error getting targets:", err);
            ws.send(
                JSON.stringify({
                    type: "error",
                    error: `Failed to get targets: ${err.message}`
                })
            );
        }
    }

    async connectTarget(ws, targetId) {
        log(`[TargetControlServer] Connecting to target: ${targetId}`);
        const target = this.cdp.targets.get(targetId);

        if (!target) {
            log(`[TargetControlServer] Target not found: ${targetId}`);
            ws.send(
                JSON.stringify({
                    type: "error",
                    error: "Target not found"
                })
            );
            return;
        }

        log(`[TargetControlServer] Target found, connected: ${target.connected}`);
        log(
            `[TargetControlServer] Target details: ${JSON.stringify({
                id: target.id,
                type: target.type,
                url: target.url,
                title: target.title,
                hasDebuggerUrl: !!target.webSocketDebuggerUrl
            })}`
        );

        // If target has no webSocketDebuggerUrl but is a page, we can still activate it
        // Pages don't need separate WebSocket connections - they use the main CDP connection
        if (!target.webSocketDebuggerUrl) {
            log(
                `[TargetControlServer] Target ${targetId} has no webSocketDebuggerUrl (type: ${target.type}), attempting direct activation...`
            );

            // Link control panel for updates
            target.setControlPanelClient(ws);
            this.targetConnections.set(targetId, ws);
            this.clients.set(ws, targetId);

            // Try to activate for page targets
            if (target.type === "page") {
                try {
                    log(`[TargetControlServer] Activating page target ${targetId}...`);
                    await target.activate();
                    log(`[TargetControlServer] Page target ${targetId} activated successfully`);
                } catch (err) {
                    log(`[TargetControlServer] Error activating page target: ${err.message}`);
                }
            }

            ws.send(
                JSON.stringify({
                    type: "targetConnected",
                    targetId: targetId,
                    title: target.title,
                    url: target.url,
                    type: target.type
                })
            );
            return;
        }

        try {
            if (!target.connected) {
                console.log(`[TargetControlServer] Connecting to target...`);
                await target.connect();
            }

            // Link the control panel WebSocket to the target instance
            target.setControlPanelClient(ws);

            this.targetConnections.set(targetId, ws);
            this.clients.set(ws, targetId);

            // Activate the target to start monitoring
            console.log(`[TargetControlServer] Activating target ${targetId}...`);
            await target.activate();
            console.log(`[TargetControlServer] Target ${targetId} activated successfully`);

            console.log(`[TargetControlServer] Successfully connected to target ${targetId}`);

            // Send connection confirmation with target details as backup
            ws.send(
                JSON.stringify({
                    type: "targetConnected",
                    targetId: targetId,
                    title: target.title,
                    url: target.url,
                    type: target.type
                })
            );
        } catch (err) {
            console.error(`[TargetControlServer] Error connecting to target:`, err);
            ws.send(
                JSON.stringify({
                    type: "error",
                    error: `Failed to connect: ${err.message}`
                })
            );
        }
    }

    async getChildren(ws, targetId) {
        try {
            const target = this.cdp.targets.get(targetId);

            if (!target) {
                ws.send(
                    JSON.stringify({
                        type: "children-list",
                        children: []
                    })
                );
                return;
            }

            // Get children from the target instance
            const children = target.getChildren ? target.getChildren() : target.children || [];

            // Convert ChromeTarget instances to plain objects
            const childrenData = children.map((child) => ({
                targetId: child.id,
                type: child.type,
                title: child.title,
                url: child.url,
                webSocketDebuggerUrl: child.webSocketDebuggerUrl
            }));

            ws.send(
                JSON.stringify({
                    type: "children-list",
                    children: childrenData
                })
            );
        } catch (err) {
            console.error("Error getting children:", err);
            ws.send(
                JSON.stringify({
                    type: "children-list",
                    children: []
                })
            );
        }
    }

    async startRecording(targetId) {
        const target = this.cdp.targets.targets.get(targetId);
        if (!target) return;

        await target.startRecording();
    }

    async stopRecording(ws, targetId) {
        const target = this.cdp.targets.targets.get(targetId);
        if (!target) return;

        const actions = await target.stopRecording();

        ws.send(
            JSON.stringify({
                type: "recording-stopped",
                actions: actions
            })
        );
    }

    async replayActions(targetId, actions, speed) {
        const target = this.cdp.targets.targets.get(targetId);
        if (!target) return;

        await target.replayActions(actions, speed);
    }

    async listPreloads(ws, targetId) {
        const target = this.cdp.targets.targets.get(targetId);
        if (!target) return;

        try {
            const result = await target.send("Page.getScripts");

            ws.send(
                JSON.stringify({
                    type: "preload:list",
                    data: result.scripts || []
                })
            );
        } catch (err) {
            // Fallback - send empty list
            ws.send(
                JSON.stringify({
                    type: "preload:list",
                    data: []
                })
            );
        }
    }

    async addPreload(ws, targetId, source, identifier) {
        const target = this.cdp.targets.targets.get(targetId);
        if (!target) return;

        try {
            await target.send("Page.addScriptToEvaluateOnNewDocument", {
                source: source,
                worldName: identifier || "preload"
            });

            // Also evaluate in current context
            await target.eval(source);

            ws.send(
                JSON.stringify({
                    type: "preload:added",
                    identifier: identifier
                })
            );

            // Refresh list
            await this.listPreloads(ws, targetId);
        } catch (err) {
            ws.send(
                JSON.stringify({
                    type: "error",
                    error: err.message
                })
            );
        }
    }

    async removePreload(ws, targetId, id) {
        const target = this.cdp.targets.targets.get(targetId);
        if (!target) return;

        try {
            await target.send("Page.removeScriptToEvaluateOnNewDocument", {
                identifier: id
            });

            ws.send(
                JSON.stringify({
                    type: "preload:removed",
                    identifier: id
                })
            );

            // Refresh list
            await this.listPreloads(ws, targetId);
        } catch (err) {
            ws.send(
                JSON.stringify({
                    type: "error",
                    error: err.message
                })
            );
        }
    }

    async injectScript(targetId, script) {
        const target = this.cdp.targets.targets.get(targetId);
        if (!target) return;

        await target.eval(script);
    }

    async evaluate(ws, targetId, expression) {
        const target = this.cdp.targets.targets.get(targetId);
        if (!target) return;

        try {
            const result = await target.eval(expression);

            ws.send(
                JSON.stringify({
                    type: "eval-result",
                    result: result?.result?.value || result
                })
            );
        } catch (err) {
            ws.send(
                JSON.stringify({
                    type: "eval-result",
                    result: "Error: " + err.message
                })
            );
        }
    }

    // Broadcast CDP events to connected clients
    broadcastEvent(targetId, method, params) {
        const client = this.targetConnections.get(targetId);
        if (client && client.readyState === 1) {
            // WebSocket.OPEN
            client.send(
                JSON.stringify({
                    type: "cdp-event",
                    targetId,
                    method,
                    params
                })
            );
        }
    }

    close() {
        this.wss.close();
    }
}
