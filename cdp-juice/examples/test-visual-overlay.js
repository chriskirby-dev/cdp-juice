/**
 * Test Visual Overlay - Demonstrates visual feedback during automation
 * Run: node examples/test-visual-overlay.js
 */

import { launchChromeWithDebug } from "../src/cdp/launcher.js";
import ChromeWebSocket from "../src/cdp/websocket.js";
import InputSimulator from "../src/input/simulator.js";

async function main() {
    console.log("Launching Chrome with debugging...");
    const port = 9223;
    const launchInfo = launchChromeWithDebug(["--start-maximized"], { port });
    console.log("Chrome launched:", launchInfo.args.join(" "));

    // Wait for browser to be ready
    await new Promise((r) => setTimeout(r, 2000));

    // Create a new page
    const newPageUrl = `http://127.0.0.1:${port}/json/new?https://www.google.com`;
    await fetch(newPageUrl).catch(() => {});
    await new Promise((r) => setTimeout(r, 1000));

    // Get page target
    const listResp = await fetch(`http://127.0.0.1:${port}/json/list`);
    const targets = await listResp.json();
    const pageTarget = targets.find((t) => t.type === "page");

    if (!pageTarget) {
        console.error("No page target found");
        process.exit(1);
    }

    console.log("Connecting to page:", pageTarget.url);

    // Connect WebSocket
    const ws = new ChromeWebSocket(pageTarget.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error("WebSocket timeout")), 5000);
        ws.on("open", () => {
            clearTimeout(timeout);
            resolve();
        });
        ws.on("error", reject);
    });

    console.log("WebSocket connected");

    // Enable domains
    await ws.enable("Runtime");
    await ws.enable("Page");

    // Create target wrapper for simulator
    const target = {
        send: (method, params) => ws.send(method, params),
        eval: (code) =>
            ws.send("Runtime.evaluate", { expression: code, returnByValue: true }).then((r) => r?.result?.value),
        enable: (domain) => ws.enable(domain),
        on: (event, handler) => ws.hook(event, handler),
        off: (event, handler) => ws.unhook(event, handler)
    };

    // Create simulator
    const simulator = new InputSimulator(target);
    await simulator.initialize();
    console.log("Simulator initialized");

    // Enable visual feedback
    console.log("\n=== Enabling Visual Overlay ===");
    await simulator.enableVisualFeedback({
        showCursor: true,
        showClicks: true,
        showHighlights: true,
        showLabels: true,
        cursorColor: "#FF0066",
        clickColor: "#00FF88",
        highlightColor: "#FFD700"
    });
    console.log("Visual feedback enabled!");

    await new Promise((r) => setTimeout(r, 1000));

    // Demo 1: Show cursor movement
    console.log("\n=== Demo 1: Cursor Movement ===");
    console.log("Moving cursor in a circle...");
    const centerX = 400;
    const centerY = 400;
    const radius = 100;
    for (let i = 0; i <= 20; i++) {
        const angle = (i / 20) * Math.PI * 2;
        const x = centerX + Math.cos(angle) * radius;
        const y = centerY + Math.sin(angle) * radius;
        await simulator.moveMouse(x, y, { steps: 5, duration: 100 });
        await new Promise((r) => setTimeout(r, 50));
    }

    await new Promise((r) => setTimeout(r, 1000));

    // Demo 2: Click demonstration
    console.log("\n=== Demo 2: Click Effects ===");
    console.log("Showing click ripple effects...");
    const clicks = [
        { x: 300, y: 300 },
        { x: 500, y: 300 },
        { x: 400, y: 400 },
        { x: 300, y: 500 },
        { x: 500, y: 500 }
    ];

    for (const pos of clicks) {
        await simulator.moveMouse(pos.x, pos.y, { steps: 10, duration: 200 });
        await new Promise((r) => setTimeout(r, 100));
        await simulator.click(pos.x, pos.y);
        await new Promise((r) => setTimeout(r, 400));
    }

    await new Promise((r) => setTimeout(r, 1000));

    // Demo 3: Element highlighting
    console.log("\n=== Demo 3: Element Highlighting ===");
    console.log("Highlighting Google search elements...");

    // Highlight search box
    await simulator.visualOverlay.highlightElement('textarea[name="q"]', "Search Input");
    await new Promise((r) => setTimeout(r, 2000));

    // Highlight search button
    await simulator.visualOverlay.highlightElement('input[name="btnK"]', "Search Button");
    await new Promise((r) => setTimeout(r, 2000));

    // Demo 4: Action labels
    console.log("\n=== Demo 4: Action Labels ===");
    await simulator.visualOverlay.showAction("🤖 Automation Demo Complete!", 3000);
    await new Promise((r) => setTimeout(r, 3000));

    // Demo 5: Interact with search
    console.log("\n=== Demo 5: Search Interaction ===");
    console.log("Typing into Google search...");

    // Click search box
    await simulator.clickElement('textarea[name="q"]', { timeout: 10000 });
    await new Promise((r) => setTimeout(r, 500));

    // Type query
    await simulator.fillInput('textarea[name="q"]', "Chrome DevTools Protocol", {
        verify: false,
        timeout: 10000
    });
    await new Promise((r) => setTimeout(r, 2000));

    console.log("\n=== Demo Complete ===");
    console.log("Visual overlay will remain active.");
    console.log("You can now see all automation actions in real-time!");
    console.log("\nPress Ctrl+C to exit");

    // Keep process alive
    await new Promise(() => {});
}

main().catch((err) => {
    console.error("Error:", err);
    process.exit(1);
});
