import Emitter from "events";
import { discoverBrowserState } from "../utils/detector.js";
import ChromeWebSocket from "./websocket.js";
import EventMonitor from "../input/recorder.js";
import InputSimulator from "../input/inputSimulator.js";

export default class ChromeTarget extends Emitter {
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
        this.initialize();
    }

    // ...rest of the full Target.js code as previously provided...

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

    // ...rest of the methods as in the original Target.js...
}
// ...existing code from Target.js...
