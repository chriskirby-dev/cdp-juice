/**
 * Test the event recording and action conversion system
 */

import CDP from "../src/cdp/main.js";

async function testRecording() {
    console.log("\n=== Recording System Test ===\n");

    // 1. Connect to Chrome
    const cdp = new CDP(9222);
    await cdp.connect();
    console.log("✓ Connected to Chrome");

    // 2. Open a test page
    const target = await cdp.targets.open({ url: "https://example.com" });
    console.log(`✓ Opened target: ${target.id}`);

    // Wait for target to be ready
    await new Promise((resolve) => setTimeout(resolve, 2000));

    // 3. Start recording
    console.log("\n--- Starting Recording ---");
    await target.startRecording();
    console.log("✓ Recording started");

    // 4. Simulate some user actions
    console.log("\n--- Simulating Actions ---");

    // Initialize simulator
    if (!target.simulator) {
        const InputSimulator = (await import("../src/input/simulator.js")).default;
        target.simulator = new InputSimulator(target);
    }

    // Navigate
    console.log("  • Navigating to example.com...");
    await target.navigate("https://example.com");
    await new Promise((resolve) => {
        target.on("Page.loadEventFired", () => resolve());
    });

    // Click
    console.log("  • Clicking...");
    await target.simulator.click(100, 100);
    await new Promise((resolve) => setTimeout(resolve, 500));

    // Type
    console.log("  • Typing...");
    await target.simulator.type("Hello World");
    await new Promise((resolve) => setTimeout(resolve, 500));

    // 5. Stop recording
    console.log("\n--- Stopping Recording ---");
    const actions = await target.stopRecording();
    console.log(`✓ Recording stopped - captured ${actions.length} actions`);

    // 6. Display captured actions
    console.log("\n--- Captured Actions ---");
    actions.forEach((action, i) => {
        console.log(`  ${i + 1}. ${action.type}:`, action);
    });

    // 7. Test replay
    if (actions.length > 0) {
        console.log("\n--- Testing Replay ---");
        console.log("Replaying actions...");
        await target.replayActions(actions, 2); // 2x speed
        console.log("✓ Replay complete");
    }

    console.log("\n=== Test Complete ===\n");
    process.exit(0);
}

// Run test
testRecording().catch((error) => {
    console.error("\n❌ Test failed:", error);
    process.exit(1);
});
