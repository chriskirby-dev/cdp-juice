/**
 * Test script to debug visual overlay initialization
 * Run this to see detailed logs about overlay injection
 */

import Launcher from "../src/cdp/launcher.js";
import InputSimulator from "../src/input/simulator.js";

async function testOverlay() {
    console.log("=== Starting Visual Overlay Test ===\n");

    const launcher = new Launcher();

    try {
        // Launch browser with a clean profile
        console.log("1. Launching Chrome...");
        const browser = await launcher.launch({
            headless: false,
            width: 1280,
            height: 720
        });

        console.log("2. Getting main page target...");
        const pageTarget = await browser.getPageTarget();

        console.log("3. Navigating to a simple page...");
        await pageTarget.navigate("http://localhost:3001/demo.html");
        await new Promise((r) => setTimeout(r, 1500)); // Wait for page to load

        console.log("\n4. Creating simulator and initializing...");
        const simulator = new InputSimulator(pageTarget);
        await simulator.initialize();

        console.log("\n5. Enabling visual feedback...");
        console.log("   Watch for overlay initialization logs below:");
        console.log("   " + "=".repeat(60));

        await simulator.enableVisualFeedback({
            showCursor: true,
            showClicks: true,
            showHighlights: true,
            showLabels: true,
            cursorColor: "#ff0066",
            clickColor: "#00ff66"
        });

        console.log("   " + "=".repeat(60));

        // Wait for overlay to initialize
        await new Promise((r) => setTimeout(r, 1500));

        console.log("\n6. Testing overlay functionality...");

        // Add a test box to verify script injection works
        console.log("   a) Adding test box to page...");
        const testResult = await pageTarget.eval(`
            (function() {
                // Add a big red test box
                const testBox = document.createElement('div');
                testBox.id = '__test_box__';
                testBox.style.cssText = 'position: fixed; top: 50px; left: 50px; width: 300px; height: 150px; background: red; color: white; z-index: 999999999; padding: 20px; font-size: 18px; font-weight: bold; border: 5px solid yellow;';
                testBox.innerHTML = 'TEST BOX<br>If you see this, script injection works!<br><br>Check if overlay cursor is visible.';
                document.body.appendChild(testBox);
                
                // Check if overlay exists
                const overlay = document.getElementById('__cdp_overlay__');
                const cursor = document.getElementById('__cdp_cursor__');
                
                return {
                    bodyExists: !!document.body,
                    overlayExists: !!overlay,
                    overlayVisible: overlay ? overlay.style.display !== 'none' : false,
                    overlayZIndex: overlay ? overlay.style.zIndex : null,
                    cursorExists: !!cursor,
                    cursorVisible: cursor ? cursor.style.display !== 'none' : false,
                    cursorZIndex: cursor ? cursor.style.zIndex : null,
                    overlayHTML: overlay ? overlay.outerHTML.substring(0, 200) : null,
                    apiExists: !!window.__CDP_OVERLAY_API__,
                    apiMethods: window.__CDP_OVERLAY_API__ ? Object.keys(window.__CDP_OVERLAY_API__) : []
                };
            })()
        `);

        console.log("\n   Overlay Status:");
        console.log("   ├─ Body exists:", testResult.bodyExists ? "✓" : "✗");
        console.log("   ├─ Overlay exists:", testResult.overlayExists ? "✓" : "✗");
        console.log("   ├─ Overlay visible:", testResult.overlayVisible ? "✓" : "✗");
        console.log("   ├─ Overlay z-index:", testResult.overlayZIndex);
        console.log("   ├─ Cursor exists:", testResult.cursorExists ? "✓" : "✗");
        console.log("   ├─ Cursor visible:", testResult.cursorVisible ? "✓" : "✗");
        console.log("   ├─ Cursor z-index:", testResult.cursorZIndex);
        console.log("   ├─ API exists:", testResult.apiExists ? "✓" : "✗");
        console.log("   └─ API methods:", testResult.apiMethods.join(", "));

        if (testResult.overlayHTML) {
            console.log("\n   Overlay HTML (first 200 chars):");
            console.log("   " + testResult.overlayHTML);
        }

        // Test cursor movement
        console.log("\n   b) Testing cursor movement...");
        await simulator.visualOverlay.moveCursor(640, 360);
        await new Promise((r) => setTimeout(r, 500));

        console.log("   c) Moving cursor in a pattern...");
        await simulator.visualOverlay.moveCursor(400, 300);
        await new Promise((r) => setTimeout(r, 300));
        await simulator.visualOverlay.moveCursor(800, 300);
        await new Promise((r) => setTimeout(r, 300));
        await simulator.visualOverlay.moveCursor(800, 500);
        await new Promise((r) => setTimeout(r, 300));
        await simulator.visualOverlay.moveCursor(400, 500);
        await new Promise((r) => setTimeout(r, 300));
        await simulator.visualOverlay.moveCursor(640, 360);

        // Test click visualization
        console.log("\n   d) Testing click visualization...");
        await simulator.visualOverlay.showClick(640, 360);
        await new Promise((r) => setTimeout(r, 500));

        console.log("\n7. ✓ Test complete!");
        console.log("\nCHECK THE BROWSER WINDOW:");
        console.log("  - You should see a RED test box");
        console.log("  - You should see a PINK cursor (if overlay working)");
        console.log("  - Cursor should have moved in a square pattern");
        console.log("\nPress Ctrl+C to exit when done examining...");

        // Keep alive
        await new Promise((r) => setTimeout(r, 60000));
    } catch (err) {
        console.error("\n✗ Test failed with error:");
        console.error(err);
    }
}

testOverlay();
