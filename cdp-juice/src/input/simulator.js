/**
 * Input Simulator - Sends native-like input events to target using CDP Input domain
 * Can also integrate with Windows native input via external libraries
 */

export default class InputSimulator {
    constructor(target) {
        this.target = target;
        this.lastMousePosition = { x: 0, y: 0 };
    }

    async initialize() {
        // Enable Runtime domain (Input domain doesn't need enabling)
        await this.target.enable("Runtime");
        this.eventListenerInjected = false;
        console.log("[Input Simulator] Initialized");
    }

    /**
     * Inject event confirmation listeners (stealth - isolated world)
     */
    async injectEventConfirmation() {
        const confirmationScript = `
        (() => {
            if (window.__CDP_CONFIRM__) return;
            window.__CDP_CONFIRM__ = true;
            
            const log = (msg) => {
                try {
                    console.log('__CDP_EVENT_FIRED__:' + msg);
                } catch(e) {}
            };
            
            document.addEventListener('click', () => log('click'), true);
            document.addEventListener('input', () => log('input'), true);
            document.addEventListener('change', () => log('change'), true);
            document.addEventListener('submit', () => log('submit'), true);
            document.addEventListener('keydown', () => log('keydown'), true);
            document.addEventListener('keyup', () => log('keyup'), true);
        })();
        `;

        // Inject into ISOLATED WORLD - page cannot access this!
        await this.target.send("Page.addScriptToEvaluateOnNewDocument", {
            source: confirmationScript,
            worldName: "__cdp_isolated__", // Isolated from page context
            includeCommandLineAPI: false
        });

        // Also inject into current page
        await this.target.eval(confirmationScript);
    }

    /**
     * Move mouse to position (generates realistic movement path)
     */
    async moveMouse(x, y, options = {}) {
        const { steps = 10, duration = 300, easing = "easeInOut" } = options;

        const startX = this.lastMousePosition.x;
        const startY = this.lastMousePosition.y;
        const deltaX = x - startX;
        const deltaY = y - startY;

        // Generate smooth path
        for (let i = 0; i <= steps; i++) {
            const t = i / steps;
            const easedT = this.ease(t, easing);

            const currentX = startX + deltaX * easedT;
            const currentY = startY + deltaY * easedT;

            await this.target.send("Input.dispatchMouseEvent", {
                type: "mouseMoved",
                x: Math.round(currentX),
                y: Math.round(currentY),
                button: "none",
                clickCount: 0
            });

            if (i < steps) {
                await this.wait(duration / steps);
            }
        }

        this.lastMousePosition = { x, y };
    }

    /**
     * Click at specific coordinates
     */
    async click(x, y, options = {}) {
        const { button = "left", clickCount = 1, delay = 50, moveFirst = true, waitForEvent = true } = options;

        // Move to position first if requested
        if (moveFirst) {
            await this.moveMouse(x, y);
        }

        const buttonMap = { left: "left", right: "right", middle: "middle" };
        const cdpButton = buttonMap[button] || "left";

        // Set up event listener if verification requested
        let eventFired = false;
        let eventResolver = null;
        const eventPromise = waitForEvent
            ? new Promise((resolve) => {
                  eventResolver = resolve;

                  // Listen for console confirmation
                  const handler = (params) => {
                      if (params.type === "log" && params.args?.[0]?.value === "__CDP_EVENT_FIRED__:click") {
                          eventFired = true;
                          this.target.off("Runtime.consoleAPICalled", handler);
                          resolve(true);
                      }
                  };

                  this.target.on("Runtime.consoleAPICalled", handler);

                  // Timeout after 2 seconds
                  setTimeout(() => {
                      this.target.off("Runtime.consoleAPICalled", handler);
                      resolve(false);
                  }, 2000);
              })
            : Promise.resolve(true);

        // Inject event confirmation listener if needed
        if (waitForEvent && !this.eventListenerInjected) {
            await this.injectEventConfirmation();
            this.eventListenerInjected = true;
        }

        // Mouse down
        await this.target.send("Input.dispatchMouseEvent", {
            type: "mousePressed",
            x: Math.round(x),
            y: Math.round(y),
            button: cdpButton,
            clickCount
        });

        await this.wait(delay);

        // Mouse up
        await this.target.send("Input.dispatchMouseEvent", {
            type: "mouseReleased",
            x: Math.round(x),
            y: Math.round(y),
            button: cdpButton,
            clickCount
        });

        this.lastMousePosition = { x, y };

        // Wait for confirmation
        if (waitForEvent) {
            const confirmed = await eventPromise;
            return { success: true, eventFired: confirmed, x, y };
        }

        return { success: true, x, y };
    }

    /**
     * Click on element by selector
     */
    async clickElement(selector, options = {}) {
        // Get element coordinates
        const coords = await this.getElementCenter(selector);
        if (!coords) {
            return { success: false, error: `Element not found: ${selector}` };
        }

        const result = await this.click(coords.x, coords.y, options);
        return { ...result, selector, element: coords };
    }

    /**
     * Press a key with optional modifiers
     */
    async pressKey(key, options = {}) {
        const {
            modifiers = { ctrl: false, alt: false, shift: false, meta: false },
            delay = 50,
            waitForEvent = true
        } = options;

        // Build modifiers bitmask
        let mod = 0;
        if (modifiers.alt) mod |= 1;
        if (modifiers.ctrl) mod |= 2;
        if (modifiers.meta) mod |= 4;
        if (modifiers.shift) mod |= 8;

        const keyEvent = {
            type: "keyDown",
            modifiers: mod,
            text: key.length === 1 ? key : undefined,
            unmodifiedText: key.length === 1 ? key : undefined,
            key: key,
            code: this.getKeyCode(key),
            windowsVirtualKeyCode: this.getVirtualKeyCode(key)
        };

        // Set up event listener if verification requested
        let eventResolver = null;
        const eventPromise = waitForEvent
            ? new Promise((resolve) => {
                  eventResolver = resolve;

                  const handler = (params) => {
                      if (params.type === "log" && params.args?.[0]?.value?.startsWith("__CDP_EVENT_FIRED__:key")) {
                          this.target.off("Runtime.consoleAPICalled", handler);
                          resolve(true);
                      }
                  };

                  this.target.on("Runtime.consoleAPICalled", handler);

                  setTimeout(() => {
                      this.target.off("Runtime.consoleAPICalled", handler);
                      resolve(false);
                  }, 1000);
              })
            : Promise.resolve(true);

        // Inject event confirmation listener if needed
        if (waitForEvent && !this.eventListenerInjected) {
            await this.injectEventConfirmation();
            this.eventListenerInjected = true;
        }

        // Key down
        await this.target.send("Input.dispatchKeyEvent", keyEvent);

        // Char event (for printable characters)
        if (key.length === 1) {
            await this.target.send("Input.dispatchKeyEvent", {
                ...keyEvent,
                type: "char"
            });
        }

        await this.wait(delay);

        // Key up
        await this.target.send("Input.dispatchKeyEvent", {
            ...keyEvent,
            type: "keyUp"
        });

        // Wait for confirmation
        if (waitForEvent) {
            const eventFired = await eventPromise;
            return { success: true, eventFired, key };
        }

        return { success: true, key };
    }

    /**
     * Type text with realistic delays
     */
    async type(text, options = {}) {
        const { delay = 50, delayVariation = 20, waitForEvent = false } = options;

        for (const char of text) {
            await this.pressKey(char, { waitForEvent });
            const randomDelay = delay + (Math.random() * delayVariation * 2 - delayVariation);
            await this.wait(randomDelay);
        }

        return { success: true, text, length: text.length };
    }

    /**
     * Press combination of keys (e.g., 'Ctrl+A', 'Shift+Enter')
     */
    async pressKeys(combination, options = {}) {
        const parts = combination.split("+").map((k) => k.trim());
        const modifiers = {
            ctrl: parts.includes("Ctrl"),
            alt: parts.includes("Alt"),
            shift: parts.includes("Shift"),
            meta: parts.includes("Meta") || parts.includes("Cmd")
        };

        const mainKey = parts[parts.length - 1];
        await this.pressKey(mainKey, { ...options, modifiers });
    }

    /**
     * Fill input field with text and optionally verify
     */
    async fillInput(selector, text, options = {}) {
        const { clear = true, pressEnter = false, verify = true } = options;

        // Click the input
        const clickResult = await this.clickElement(selector, { waitForEvent: verify });
        if (!clickResult.success) {
            return clickResult;
        }

        await this.wait(100);

        // Clear existing content if requested
        if (clear) {
            await this.pressKeys("Ctrl+A", { waitForEvent: false });
            await this.wait(50);
            await this.pressKey("Backspace", { waitForEvent: false });
            await this.wait(50);
        }

        // Type the text
        await this.type(text, { ...options, waitForEvent: false });

        // Press Enter if requested
        if (pressEnter) {
            await this.wait(100);
            await this.pressKey("Enter", { waitForEvent: verify });
        }

        // Verify the value was set
        if (verify) {
            await this.wait(100);
            const result = await this.target.eval(`
                (function() {
                    const el = document.querySelector('${selector}');
                    return el ? el.value : null;
                })()
            `);

            const actualValue = result?.result?.value;
            const success = actualValue === text;

            return {
                success,
                selector,
                expectedValue: text,
                actualValue,
                verified: success
            };
        }

        return { success: true, selector, value: text };
    }

    /**
     * Scroll the page
     */
    async scroll(x, y, options = {}) {
        const { smooth = true, duration = 500 } = options;

        if (smooth) {
            // Use CDP's scroll synthesis for smooth scrolling
            await this.target.send("Input.synthesizeScrollGesture", {
                x: this.lastMousePosition.x,
                y: this.lastMousePosition.y,
                xDistance: x,
                yDistance: -y,
                speed: 1000
            });
        } else {
            // Use mouse wheel events
            await this.target.send("Input.dispatchMouseEvent", {
                type: "mouseWheel",
                x: this.lastMousePosition.x,
                y: this.lastMousePosition.y,
                deltaX: x,
                deltaY: y
            });
        }
    }

    /**
     * Get element center coordinates
     */
    async getElementCenter(selector) {
        try {
            const result = await this.target.eval(`
                (function() {
                    const el = document.querySelector('${selector}');
                    if (!el) return null;
                    const rect = el.getBoundingClientRect();
                    return {
                        x: rect.left + rect.width / 2,
                        y: rect.top + rect.height / 2,
                        width: rect.width,
                        height: rect.height
                    };
                })()
            `);

            return result?.result?.value;
        } catch (err) {
            console.error("[Input Simulator] Error getting element coordinates:", err);
            return null;
        }
    }

    /**
     * Drag from one position to another
     */
    async drag(fromX, fromY, toX, toY, options = {}) {
        const { steps = 20, duration = 500 } = options;

        // Move to start position
        await this.moveMouse(fromX, fromY);
        await this.wait(100);

        // Mouse down
        await this.target.send("Input.dispatchMouseEvent", {
            type: "mousePressed",
            x: Math.round(fromX),
            y: Math.round(fromY),
            button: "left",
            clickCount: 1
        });

        await this.wait(50);

        // Drag to end position
        const deltaX = toX - fromX;
        const deltaY = toY - fromY;

        for (let i = 1; i <= steps; i++) {
            const t = i / steps;
            const easedT = this.ease(t, "easeInOut");

            const currentX = fromX + deltaX * easedT;
            const currentY = fromY + deltaY * easedT;

            await this.target.send("Input.dispatchMouseEvent", {
                type: "mouseMoved",
                x: Math.round(currentX),
                y: Math.round(currentY),
                button: "left",
                clickCount: 1
            });

            await this.wait(duration / steps);
        }

        await this.wait(50);

        // Mouse up
        await this.target.send("Input.dispatchMouseEvent", {
            type: "mouseReleased",
            x: Math.round(toX),
            y: Math.round(toY),
            button: "left",
            clickCount: 1
        });

        this.lastMousePosition = { x: toX, y: toY };
    }

    /**
     * Hover over element
     */
    async hover(selector, options = {}) {
        const coords = await this.getElementCenter(selector);
        if (!coords) {
            throw new Error(`Element not found: ${selector}`);
        }

        await this.moveMouse(coords.x, coords.y, options);
    }

    /**
     * Easing functions for natural movement
     */
    ease(t, type = "linear") {
        switch (type) {
            case "linear":
                return t;
            case "easeInOut":
                return t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t;
            case "easeIn":
                return t * t;
            case "easeOut":
                return t * (2 - t);
            case "easeInCubic":
                return t * t * t;
            case "easeOutCubic":
                return --t * t * t + 1;
            default:
                return t;
        }
    }

    /**
     * Get keyboard code for key
     */
    getKeyCode(key) {
        const codes = {
            Enter: "Enter",
            Tab: "Tab",
            Backspace: "Backspace",
            Escape: "Escape",
            Space: "Space",
            " ": "Space",
            ArrowLeft: "ArrowLeft",
            ArrowRight: "ArrowRight",
            ArrowUp: "ArrowUp",
            ArrowDown: "ArrowDown",
            Delete: "Delete",
            Home: "Home",
            End: "End",
            PageUp: "PageUp",
            PageDown: "PageDown"
        };

        if (codes[key]) return codes[key];
        if (key.length === 1) return "Key" + key.toUpperCase();
        return key;
    }

    /**
     * Get Windows virtual key code
     */
    getVirtualKeyCode(key) {
        const vkCodes = {
            Enter: 0x0d,
            Tab: 0x09,
            Backspace: 0x08,
            Escape: 0x1b,
            Space: 0x20,
            " ": 0x20,
            ArrowLeft: 0x25,
            ArrowUp: 0x26,
            ArrowRight: 0x27,
            ArrowDown: 0x28,
            Delete: 0x2e,
            Home: 0x24,
            End: 0x23,
            PageUp: 0x21,
            PageDown: 0x22,
            Control: 0x11,
            Shift: 0x10,
            Alt: 0x12
        };

        if (vkCodes[key]) return vkCodes[key];

        // For single characters
        if (key.length === 1) {
            const char = key.toUpperCase();
            if (char >= "A" && char <= "Z") {
                return char.charCodeAt(0);
            }
            if (char >= "0" && char <= "9") {
                return char.charCodeAt(0);
            }
        }

        return 0;
    }

    /**
     * Wait helper
     */
    wait(ms) {
        return new Promise((resolve) => setTimeout(resolve, ms));
    }

    /**
     * Replay recorded events from EventMonitor
     */
    async replayEvents(events, options = {}) {
        const { speed = 1, skipNavigation = false } = options;

        console.log(`[Input Simulator] Replaying ${events.length} events at ${speed}x speed`);

        for (let i = 0; i < events.length; i++) {
            const event = events[i];

            // Calculate delay
            if (i > 0) {
                const delay = (event.timestamp - events[i - 1].timestamp) / speed;
                await this.wait(delay);
            }

            try {
                switch (event.type) {
                    case "click":
                        console.log(`  [${i + 1}] Click: ${event.selector}`);
                        if (event.selector) {
                            await this.clickElement(event.selector);
                        } else {
                            await this.click(event.x, event.y);
                        }
                        break;

                    case "input":
                        console.log(`  [${i + 1}] Input: ${event.selector}`);
                        await this.fillInput(event.selector, event.value);
                        break;

                    case "formSubmit":
                        console.log(`  [${i + 1}] Form Submit: ${event.selector}`);
                        if (event.selector) {
                            // Click submit button or press Enter
                            await this.pressKey("Enter");
                        }
                        break;

                    case "navigation":
                        if (!skipNavigation) {
                            console.log(`  [${i + 1}] Navigate: ${event.url}`);
                            await this.target.navigate(event.url);
                        }
                        break;

                    case "scroll":
                        console.log(`  [${i + 1}] Scroll: (${event.x}, ${event.y})`);
                        await this.target.eval(`window.scrollTo(${event.x}, ${event.y})`);
                        break;

                    case "mouseMove":
                        console.log(
                            `  [${i + 1}] Mouse Move: ${event.from.x},${event.from.y} → ${event.to.x},${event.to.y}`
                        );
                        await this.moveMouse(event.to.x, event.to.y);
                        break;

                    case "keypress":
                        console.log(`  [${i + 1}] Keypress: ${event.key}`);
                        const modifiers = {
                            ctrl: event.ctrl,
                            alt: event.alt,
                            shift: event.shift,
                            meta: event.meta
                        };
                        await this.pressKey(event.key, { modifiers });
                        break;
                }
            } catch (err) {
                console.error(`  [${i + 1}] Error:`, err.message);
            }
        }

        console.log("[Input Simulator] Replay complete");
    }
}
