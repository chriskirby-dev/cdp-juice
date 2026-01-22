/**
 * Start the Target Control Server for recording
 * This server handles recording, replay, and target management
 */

import CDP from "../src/cdp/main.js";
import TargetControlServer from "../src/cdp/targetControlServer.js";

async function start() {
    console.log("=== Starting Target Control Server ===\n");

    // Connect to Chrome
    const cdp = new CDP(9222);
    console.log("Connecting to Chrome on port 9222...");

    await cdp.connect();
    console.log("✓ Connected to Chrome");

    // Start Target Control Server
    const targetControl = new TargetControlServer(cdp, 3300);
    console.log("✓ Target Control Server started on port 3300");

    console.log("\nReady for recording!");
    console.log("- Open the control panel: http://localhost:3000");
    console.log("- Click 'Start Recording' to begin");
    console.log("- Recording will happen on the active browser tab");
    console.log("\nPress Ctrl+C to stop");

    // Keep alive
    process.on("SIGINT", () => {
        console.log("\n\nShutting down...");
        targetControl.close();
        process.exit(0);
    });
}

start().catch((error) => {
    console.error("Failed to start:", error);
    process.exit(1);
});
