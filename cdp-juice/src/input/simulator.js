/**
 * Input Simulator - Sends native-like input events to target using CDP Input domain
 * Can also integrate with Windows native input via external libraries
 */

import VisualOverlay from "./visualOverlay.js";
import Keyboard from "./keyboard.js";

export default class InputSimulator {
    constructor(target) {
        this.target = target;
        this.lastMousePosition = { x: 0, y: 0 };
        this.visualOverlay = new VisualOverlay(target);
        this.keyboard = new Keyboard(target);
        this.visualFeedbackEnabled = false;
    }

    async initialize() {
        // Enable Runtime domain (Input domain doesn't need enabling)
        await this.target.enable("Runtime");
        this.eventListenerInjected = false;
        console.log("[Input Simulator] Initialized");
    }

    /**
     * Enable visual feedback overlay
     */
    async enableVisualFeedback(options = {}) {
        await this.visualOverlay.initialize(options);
        this.visualFeedbackEnabled = true;
        console.log("[Input Simulator] Visual feedback enabled");
    }

    /**
     * Disable visual feedback overlay
     */
    async disableVisualFeedback() {
        await this.visualOverlay.remove();
        this.visualFeedbackEnabled = false;
        console.log("[Input Simulator] Visual feedback disabled");
    }

    /**
     * Wait for an element to exist (and optionally be visible) on the page.
     * Returns true if found before timeout, false otherwise.
     * Uses CDP DOM APIs (no script injection).
     */
    async waitForElement(selector, options = {}) {
        const timeout = Number(options.timeout || 15000);
        const poll = Number(options.poll || 200);
        const requireVisible = options.visible !== undefined ? !!options.visible : true;

        const start = Date.now();
        while (Date.now() - start < timeout) {
            try {
                // Enable DOM domain if not already
                await this.target.enable("DOM");

                // Get document root
                const { root } = await this.target.send("DOM.getDocument", { depth: 0 });

                // Build selector string based on input type
                let querySelectorStr;
                if (typeof selector === "string") {
                    querySelectorStr = selector.trim();
                } else if (selector && selector.selector) {
                    querySelectorStr = String(selector.selector).trim();
                } else if (selector && selector.text) {
                    // For text-based selectors, use XPath (fallback to eval for complex text matching)
                    querySelectorStr = null;
                } else {
                    await this.wait(poll);
                    continue;
                }

                if (!querySelectorStr) {
                    // Complex text matching - fallback to eval
                    const expr = `(function(){
                        const sel = ${JSON.stringify(selector)};
                        const nodes = document.querySelectorAll('a,button,input,textarea,select,span,div,label,p,li,td');
                        const needle = String(sel.text).toLowerCase();
                        for (const el of nodes) {
                            const txt = ((el.textContent || '') + (el.value || '')).toLowerCase();
                            if (txt.indexOf(needle) !== -1) {
                                const style = window.getComputedStyle(el);
                                const rect = el.getBoundingClientRect();
                                const visible = !!(rect.width || rect.height) && style.visibility !== 'hidden' && el.offsetParent !== null;
                                return { exists: true, visible };
                            }
                        }
                        return { exists: false };
                    })()`;
                    const val = await this.target.eval(expr);
                    if (val && val.exists && (!requireVisible || val.visible)) return true;
                    await this.wait(poll);
                    continue;
                }

                // Query using CDP DOM.querySelector
                const { nodeId } = await this.target.send("DOM.querySelector", {
                    nodeId: root.nodeId,
                    selector: querySelectorStr
                });

                if (!nodeId) {
                    await this.wait(poll);
                    continue;
                }

                // Element exists - check visibility if required
                if (requireVisible) {
                    const boxModel = await this.target.send("DOM.getBoxModel", { nodeId }).catch(() => null);
                    if (!boxModel || !boxModel.model) {
                        await this.wait(poll);
                        continue;
                    }
                    // Element is visible if it has a box model
                    return true;
                } else {
                    // Element exists, visibility not required
                    return true;
                }
            } catch (e) {
                // swallow and retry
            }
            await this.wait(poll);
        }
        return false;
    }

    /**
     * Find element node ID using XPath (for text-based searches)
     */
    async findElementByXPath(xpath) {
        try {
            await this.target.enable("DOM");
            const { root } = await this.target.send("DOM.getDocument", { depth: -1 });

            const { searchId, resultCount } = await this.target.send("DOM.performSearch", {
                query: xpath,
                includeUserAgentShadowDOM: true
            });

            if (resultCount === 0) {
                await this.target.send("DOM.discardSearchResults", { searchId });
                return null;
            }

            const { nodeIds } = await this.target.send("DOM.getSearchResults", {
                searchId,
                fromIndex: 0,
                toIndex: 1
            });

            await this.target.send("DOM.discardSearchResults", { searchId });

            return nodeIds && nodeIds.length > 0 ? nodeIds[0] : null;
        } catch (err) {
            console.error("[Simulator] XPath search failed:", err);
            return null;
        }
    }

    /**
     * Convert selector object to XPath or CSS selector string
     */
    getSelectorString(selector) {
        if (typeof selector === "string") {
            return { type: "css", value: selector.trim() };
        }

        if (selector.selector) {
            return { type: "css", value: selector.selector.trim() };
        }

        if (selector.text) {
            // Build XPath for text content search
            const text = String(selector.text).toLowerCase();
            const elements = ["a", "button", "input", "textarea", "select", "span", "div", "label", "p", "li", "td"];
            const xpaths = elements.map(
                (tag) =>
                    `//${tag}[contains(translate(., 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz'), '${text}')]`
            );
            return { type: "xpath", value: xpaths.join(" | ") };
        }

        return null;
    }

    /**
     * Find element node ID using selector (CSS or XPath)
     */
    async findElement(selector) {
        const sel = this.getSelectorString(selector);
        if (!sel) return null;

        try {
            await this.target.enable("DOM");
            const { root } = await this.target.send("DOM.getDocument", { depth: 0 });

            if (sel.type === "css") {
                const { nodeId } = await this.target.send("DOM.querySelector", {
                    nodeId: root.nodeId,
                    selector: sel.value
                });
                return nodeId || null;
            } else if (sel.type === "xpath") {
                return await this.findElementByXPath(sel.value);
            }
        } catch (err) {
            console.error("[Simulator] Element search failed:", err);
            return null;
        }

        return null;
    }

    /**
     * Ensure element is visible by scrolling it into view in page context.
     * Returns true if element exists (visible or made visible), false otherwise.
     */
    async ensureElementVisible(selector, options = {}) {
        // First wait for the element to exist on the page (don't require visible)
        const exist = await this.waitForElement(selector, {
            timeout: options.timeout || 10000,
            visible: false,
            poll: options.poll
        });
        if (!exist) return false;

        // Find element using CDP (CSS or XPath)
        const nodeId = await this.findElement(selector);
        if (!nodeId) return false;

        // Scroll into view using CDP
        try {
            await this.target.send("DOM.scrollIntoViewIfNeeded", { nodeId });
        } catch (e) {
            // Element might already be visible
        }

        // Wait briefly for the element to become visible after scroll
        const after = await this.waitForElement(selector, {
            timeout: options.afterScrollTimeout || 4000,
            visible: true,
            poll: options.poll || 150
        });
        return !!after;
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
    /**
     * Generate human-like bezier curve control points with randomness
     */
    generateHumanBezierPath(startX, startY, endX, endY) {
        const distance = Math.sqrt(Math.pow(endX - startX, 2) + Math.pow(endY - startY, 2));

        // Add random control points for bezier curve (more realistic than straight line)
        const controlPoint1X = startX + (endX - startX) * (0.25 + Math.random() * 0.1);
        const controlPoint1Y =
            startY + (endY - startY) * (0.25 + Math.random() * 0.1) + (Math.random() - 0.5) * distance * 0.2;

        const controlPoint2X = startX + (endX - startX) * (0.75 + Math.random() * 0.1);
        const controlPoint2Y =
            startY + (endY - startY) * (0.75 + Math.random() * 0.1) + (Math.random() - 0.5) * distance * 0.2;

        return { controlPoint1X, controlPoint1Y, controlPoint2X, controlPoint2Y };
    }

    /**
     * Calculate point on cubic bezier curve
     */
    bezierPoint(t, start, cp1, cp2, end) {
        const t2 = t * t;
        const t3 = t2 * t;
        const mt = 1 - t;
        const mt2 = mt * mt;
        const mt3 = mt2 * mt;

        return mt3 * start + 3 * mt2 * t * cp1 + 3 * mt * t2 * cp2 + t3 * end;
    }

    /**
     * Human-like mouse movement with bezier curves and randomness
     */
    async moveMouse(x, y, options = {}) {
        const startX = this.lastMousePosition.x;
        const startY = this.lastMousePosition.y;

        // Calculate distance
        const distance = Math.sqrt(Math.pow(x - startX, 2) + Math.pow(y - startY, 2));

        // If no duration provided, calculate based on distance (400 pixels/second)
        const defaultDuration = Math.max(200, Math.min(1500, distance / 0.4));

        const { humanLike = true, steps = 40, duration = defaultDuration, easing = "easeInOut" } = options;

        // Log mouse movement for debugging
        console.log(
            `[Mouse Movement] Moving from (${Math.round(startX)}, ${Math.round(startY)}) to (${Math.round(
                x
            )}, ${Math.round(y)}) - Distance: ${Math.round(distance)}px, Duration: ${Math.round(duration)}ms`
        );

        if (!humanLike) {
            // Simple linear movement
            const deltaX = x - startX;
            const deltaY = y - startY;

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

                if (this.visualFeedbackEnabled) {
                    await this.visualOverlay.moveCursor(Math.round(currentX), Math.round(currentY));
                }

                if (i < steps) {
                    await this.wait(duration / steps);
                }
            }
        } else {
            // Human-like movement with bezier curve and randomness
            const { controlPoint1X, controlPoint1Y, controlPoint2X, controlPoint2Y } = this.generateHumanBezierPath(
                startX,
                startY,
                x,
                y
            );

            for (let i = 0; i <= steps; i++) {
                const t = i / steps;
                const easedT = this.ease(t, easing);

                // Calculate position on bezier curve
                let currentX = this.bezierPoint(easedT, startX, controlPoint1X, controlPoint2X, x);
                let currentY = this.bezierPoint(easedT, startY, controlPoint1Y, controlPoint2Y, y);

                // Add micro-jitter for realism (smaller near start/end)
                const jitterAmount = Math.sin(t * Math.PI) * 2; // Peak jitter in middle
                currentX += (Math.random() - 0.5) * jitterAmount;
                currentY += (Math.random() - 0.5) * jitterAmount;

                await this.target.send("Input.dispatchMouseEvent", {
                    type: "mouseMoved",
                    x: Math.round(currentX),
                    y: Math.round(currentY),
                    button: "none",
                    clickCount: 0
                });

                if (this.visualFeedbackEnabled) {
                    await this.visualOverlay.moveCursor(Math.round(currentX), Math.round(currentY));
                }

                if (i < steps) {
                    // Randomize step duration slightly for human-like timing
                    const stepDuration = (duration / steps) * (0.8 + Math.random() * 0.4);
                    await this.wait(stepDuration);
                }
            }
        }

        this.lastMousePosition = { x, y };
    }

    /**
     * Click at specific coordinates
     */
    async click(x, y, options = {}) {
        const { button = "left", clickCount = 1, delay = 50, moveFirst = true, waitForEvent = true } = options;

        // Add slight randomness to the target position (not perfect center)
        const offsetX = (Math.random() - 0.5) * 8; // ±4 pixels
        const offsetY = (Math.random() - 0.5) * 8; // ±4 pixels
        const targetX = x + offsetX;
        const targetY = y + offsetY;

        // Move to position first if requested
        if (moveFirst) {
            // Calculate distance for duration
            const startX = this.lastMousePosition.x;
            const startY = this.lastMousePosition.y;
            const distance = Math.sqrt(Math.pow(targetX - startX, 2) + Math.pow(targetY - startY, 2));

            // Calculate duration based on distance (pixels per second)
            // Use ~400 pixels/second as base speed, with min 200ms and max 1500ms
            const baseDuration = Math.max(200, Math.min(1500, distance / 0.4));

            console.log(
                `[Click] Distance: ${Math.round(distance)}px, Duration: ${Math.round(
                    baseDuration
                )}ms, Offset: (${offsetX.toFixed(1)}, ${offsetY.toFixed(1)})`
            );

            await this.moveMouse(targetX, targetY, { duration: baseDuration });
        }

        const buttonMap = { left: "left", right: "right", middle: "middle" };
        const cdpButton = buttonMap[button] || "left";

        // Show visual click feedback at the actual click position
        if (this.visualFeedbackEnabled) {
            await this.visualOverlay.showClick(targetX, targetY);
        }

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

        // Mouse down at the offset position
        await this.target.send("Input.dispatchMouseEvent", {
            type: "mousePressed",
            x: Math.round(targetX),
            y: Math.round(targetY),
            button: cdpButton,
            clickCount
        });

        await this.wait(delay);

        // Mouse up at the offset position
        await this.target.send("Input.dispatchMouseEvent", {
            type: "mouseReleased",
            x: Math.round(targetX),
            y: Math.round(targetY),
            button: cdpButton,
            clickCount
        });

        this.lastMousePosition = { x: targetX, y: targetY };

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
        // Ensure the element exists and is visible (unless caller disabled visibility check)
        const waitOptions = {
            timeout: options.timeout || 15000,
            visible: options.visible !== undefined ? options.visible : true,
            poll: options.poll
        };
        const ok = await this.ensureElementVisible(selector, waitOptions);
        if (!ok) {
            const selDesc = typeof selector === "string" ? selector : JSON.stringify(selector);
            return { success: false, error: `Element not found or not ready: ${selDesc}` };
        }

        // Scroll element into view BEFORE getting coordinates
        const querySelectorStr = typeof selector === "string" ? selector : selector.selector;
        console.log("[clickElement] Preparing to scroll, selector:", querySelectorStr);
        if (querySelectorStr) {
            console.log("[clickElement] Calling scrollToElement...");
            const scrolled = await this.scrollToElement(querySelectorStr);
            console.log("[clickElement] scrollToElement returned:", scrolled);
        } else {
            console.log("[clickElement] No querySelectorStr, skipping scroll");
        }

        // Show visual highlight
        if (this.visualFeedbackEnabled) {
            const label =
                typeof selector === "string"
                    ? `Click: ${selector}`
                    : `Click: ${selector.text || selector.selector || "element"}`;
            await this.visualOverlay.highlightElement(selector, label);
        }

        // Get element coordinates AFTER scrolling
        const coords = await this.getElementCenter(selector, { skipScroll: true });
        if (!coords) {
            const selDesc = typeof selector === "string" ? selector : JSON.stringify(selector);
            return { success: false, error: `Could not determine element coordinates: ${selDesc}` };
        }

        const result = await this.click(coords.x, coords.y, options);
        return { ...result, selector, element: coords };
    }

    /**
     * Press a key with optional modifiers (delegates to Keyboard class)
     */
    async pressKey(key, options = {}) {
        const { modifiers = { ctrl: false, alt: false, shift: false, meta: false }, delay = 50 } = options;

        // Build modifiers bitmask
        let mod = 0;
        if (modifiers.alt) mod |= 1;
        if (modifiers.ctrl) mod |= 2;
        if (modifiers.meta) mod |= 4;
        if (modifiers.shift) mod |= 8;

        return await this.keyboard.press(key, { modifiers: mod, delay });
    }

    /**
     * Type text with realistic delays (delegates to Keyboard class)
     */
    async type(text, options = {}) {
        return await this.keyboard.type(text, options);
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

        // Show visual action
        if (this.visualFeedbackEnabled) {
            const label = typeof selector === "string" ? `Type: "${text}" into ${selector}` : `Type: "${text}"`;
            await this.visualOverlay.highlightElement(selector, label);
        }

        // Click the input
        const clickResult = await this.clickElement(selector, {
            waitForEvent: verify,
            timeout: options.timeout || 5000
        });
        if (!clickResult.success) {
            return clickResult;
        }

        // Wait for focus using CDP binding approach
        const selectorStr = typeof selector === "string" ? selector : selector.selector;

        // First, check if element is already focused before clicking
        const checkAlreadyFocused = `
            (function() {
                const selector = ${JSON.stringify(selectorStr)};
                const element = document.querySelector(selector);
                return element && document.activeElement === element;
            })()
        `;

        const isAlreadyFocused = await this.target.eval(checkAlreadyFocused);

        if (isAlreadyFocused) {
            console.log("[Simulator] ✓ Element already focused, skipping focus wait");
        } else {
            // Element not focused yet, set up CDP binding for focus event
            const bindingName = `__cdpFocusEvent_${Date.now()}`;

            const focusPromise = new Promise(async (resolve) => {
                let focusReceived = false;

                // Set up Runtime binding to receive focus event
                const handler = (params) => {
                    if (params.name === bindingName) {
                        focusReceived = true;
                        this.target.off("Runtime.bindingCalled", handler);
                        console.log("[Simulator] ✓ Focus event received via CDP binding");
                        resolve(true);
                    }
                };

                this.target.on("Runtime.bindingCalled", handler);

                try {
                    // Add the binding
                    await this.target.send("Runtime.addBinding", { name: bindingName });

                    // Inject focus event listener that calls the binding
                    await this.target.eval(`
                        (function() {
                            const selector = ${JSON.stringify(selectorStr)};
                            const element = document.querySelector(selector);
                            
                            if (element) {
                                element.addEventListener('focus', function() {
                                    if (typeof ${bindingName} === 'function') {
                                        ${bindingName}('focused');
                                    }
                                }, { once: true });
                            }
                        })()
                    `);
                } catch (err) {
                    console.warn("[Simulator] Failed to set up binding:", err.message);
                }

                // Timeout after 2 seconds
                setTimeout(async () => {
                    this.target.off("Runtime.bindingCalled", handler);
                    if (!focusReceived) {
                        console.warn("[Simulator] ⚠ Focus event not received within timeout");
                    }

                    // Clean up binding
                    try {
                        await this.target.send("Runtime.removeBinding", { name: bindingName });
                    } catch (err) {
                        // Ignore cleanup errors
                    }

                    resolve(false);
                }, 2000);
            });

            try {
                console.log("[Simulator] Focus binding added, waiting for focus event...");

                // Wait for focus event or timeout
                const focusReceived = await focusPromise;

                if (!focusReceived) {
                    // Try to force focus as fallback
                    console.log("[Simulator] Attempting to force focus as fallback");
                    await this.target.eval(`
                        (function() {
                            const selector = ${JSON.stringify(selectorStr)};
                            const element = document.querySelector(selector);
                            if (element) {
                                element.focus();
                                console.log('[Focus] Forced focus on element');
                            }
                        })()
                    `);
                }
            } catch (err) {
                console.warn("[Simulator] Focus event binding failed:", err.message);
            }
        }

        // Give focus time to settle
        await this.wait(200);

        // Clear existing content if requested
        if (clear) {
            await this.pressKeys("Ctrl+A", { waitForEvent: false });
            await this.wait(150);
            await this.pressKey("Backspace", { waitForEvent: false });
            await this.wait(200);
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
                    const sel = ${JSON.stringify(selector)};
                    try {
                        const find = (s) => {
                            try {
                                if (typeof s === 'string' && s.trim()) return document.querySelector(s);
                                if (s && s.selector && String(s.selector).trim()) {
                                    const nodes = document.querySelectorAll(s.selector);
                                    const text = s.text;
                                    const match = s.match || 'contains';
                                    for (const el of nodes) {
                                        const txt = ((el.textContent || '') + (el.value || '')).trim();
                                        if (text) {
                                            const a = txt.toLowerCase();
                                            const b = String(text).toLowerCase();
                                            if (match === 'exact' ? a === b : a.indexOf(b) !== -1) return el;
                                        } else return el;
                                    }
                                    return null;
                                }
                                if (s && s.text) {
                                    const nodes = document.querySelectorAll('a,button,input,textarea,select,span,div,label,p,li,td');
                                    const needle = String(s.text).toLowerCase();
                                    for (const el of nodes) {
                                        const txt = ((el.textContent || '') + (el.value || '')).toLowerCase();
                                        if (txt.indexOf(needle) !== -1) return el;
                                    }
                                }
                            } catch (e) {}
                            return null;
                        };
                        const el = find(sel);
                        return el ? (el.value !== undefined ? el.value : (el.textContent || null)) : null;
                    } catch (e) { return null; }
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
     * Scroll element into view using realistic mouse wheel movements
     * Returns true if scrolling was performed, false if element already visible
     */
    async scrollToElement(selector) {
        try {
            console.log("[Simulator] scrollToElement called for:", selector);

            // Find element using CDP (CSS or XPath)
            const nodeId = await this.findElement(selector);
            if (!nodeId) {
                console.log("[Simulator] scrollToElement: element not found");
                return false;
            }

            // Get the box model to determine position
            const boxModel = await this.target.send("DOM.getBoxModel", { nodeId });
            if (!boxModel || !boxModel.model || !boxModel.model.content) {
                console.log("[Simulator] scrollToElement: could not get box model");
                return false;
            }

            // Get viewport size using CDP Page domain
            await this.target.enable("Page");
            const layoutMetrics = await this.target.send("Page.getLayoutMetrics");
            const viewportHeight = layoutMetrics.visualViewport.clientHeight;
            const viewportWidth = layoutMetrics.visualViewport.clientWidth;

            console.log("[Simulator] Viewport:", viewportWidth, "x", viewportHeight);

            // Calculate element center from box model
            const content = boxModel.model.content;
            const elementTop = content[1];
            const elementBottom = content[5];
            const elementCenterY = (elementTop + elementBottom) / 2;

            console.log("[Simulator] Element Y:", elementCenterY, "Viewport height:", viewportHeight);

            // Check if element is already reasonably visible (in middle 60% of viewport)
            const topMargin = viewportHeight * 0.2;
            const bottomMargin = viewportHeight * 0.8;

            if (elementCenterY >= topMargin && elementCenterY <= bottomMargin) {
                console.log("[Simulator] Element already visible, no scroll needed");
                return false;
            }

            // Calculate how much to scroll to center the element
            const targetY = elementCenterY - viewportHeight / 2;
            console.log("[Simulator] Need to scroll by:", targetY, "pixels");

            // Don't scroll if distance is too small (less than 50px)
            if (Math.abs(targetY) < 50) {
                console.log("[Simulator] Scroll distance too small, skipping");
                return false;
            }

            // Scroll in realistic increments (simulate mouse wheel)
            const scrollIncrement = 100; // pixels per wheel tick
            const scrollSteps = Math.ceil(Math.abs(targetY) / scrollIncrement);
            const direction = targetY > 0 ? 1 : -1;

            console.log(`[Simulator] Scrolling in ${scrollSteps} steps (${scrollIncrement}px each)`);

            for (let i = 0; i < scrollSteps; i++) {
                const remainingDistance = Math.abs(targetY) - i * scrollIncrement;
                const scrollAmount = Math.min(scrollIncrement, remainingDistance) * direction;

                console.log(`[Simulator] Scroll step ${i + 1}/${scrollSteps}: ${scrollAmount}px`);

                // Use mouse wheel event
                await this.target.send("Input.dispatchMouseEvent", {
                    type: "mouseWheel",
                    x: this.lastMousePosition.x,
                    y: this.lastMousePosition.y,
                    deltaX: 0,
                    deltaY: scrollAmount
                });

                // Random delay between wheel movements (30-80ms)
                await this.wait(30 + Math.random() * 50);
            }

            // Final small delay to let page settle
            await this.wait(50);
            return true;
        } catch (err) {
            console.error("[Simulator] Error scrolling to element:", err);
            return false;
        }
    }

    /**
     * Check if a specific element is currently focused
     * Returns true if the element matching the selector is focused, false otherwise
     */
    async isElementFocused(selector) {
        try {
            // Build selector string
            let querySelectorStr;
            if (typeof selector === "string") {
                querySelectorStr = selector.trim();
            } else if (selector && selector.selector) {
                querySelectorStr = String(selector.selector).trim();
            } else {
                console.warn("[Simulator] Invalid selector format:", selector);
                return false;
            }

            // Use eval to check if the element is focused using document.activeElement
            const checkScript = `
                (function() {
                    const selector = ${JSON.stringify(querySelectorStr)};
                    const element = document.querySelector(selector);
                    const activeElement = document.activeElement;
                    
                    console.log('[Focus Check] Target selector:', selector);
                    console.log('[Focus Check] Target element:', element);
                    console.log('[Focus Check] Active element:', activeElement);
                    console.log('[Focus Check] Match:', element === activeElement);
                    
                    return element && activeElement && element === activeElement;
                })()
            `;

            const isFocused = await this.target.eval(checkScript);

            console.log(`[Simulator] Focus check for ${querySelectorStr}: ${isFocused}`);
            return isFocused;
        } catch (err) {
            console.warn("[Simulator] isElementFocused error:", err);
            return false;
        }
    }

    /**
     * Wait for a specific element to be focused
     * Returns true if element becomes focused within timeout, false otherwise
     */
    async waitForElementFocus(selector, options = {}) {
        const { timeout = 5000, poll = 100 } = options;

        const selectorStr = typeof selector === "string" ? selector : JSON.stringify(selector);
        console.log(`[Simulator] Waiting for element to be focused: ${selectorStr}`);

        // Give browser time to process the click event before we start checking
        await this.wait(100);

        const start = Date.now();
        let attempts = 0;

        while (Date.now() - start < timeout) {
            attempts++;
            if (await this.isElementFocused(selector)) {
                console.log(
                    `[Simulator] ✓ Element is now focused after ${Date.now() - start}ms (${attempts} attempts)`
                );
                return true;
            }
            await this.wait(poll);
        }

        console.warn(`[Simulator] ✗ Element did not become focused within ${timeout}ms (${attempts} attempts)`);
        return false;
    }

    /**
     * Get element center coordinates using CDP DOM.getBoxModel (no script injection)
     */
    async getElementCenter(selector, options = {}) {
        const { skipScroll = false } = options;

        try {
            // short presence check first
            const present = await this.waitForElement(selector, { timeout: 8000, visible: false, poll: 150 });
            if (!present) return null;

            // Find element using CDP (CSS or XPath)
            const nodeId = await this.findElement(selector);
            if (!nodeId) return null;

            // Scroll element into view using realistic mouse wheel movements (unless skipScroll is true)
            if (!skipScroll) {
                await this.scrollToElement(selector);
            }

            // Get box model for precise coordinates
            const boxModel = await this.target.send("DOM.getBoxModel", { nodeId });
            if (!boxModel || !boxModel.model || !boxModel.model.content) return null;

            // content is an array of [x1, y1, x2, y2, x3, y3, x4, y4] representing the quad
            const content = boxModel.model.content;
            const x = (content[0] + content[2] + content[4] + content[6]) / 4;
            const y = (content[1] + content[3] + content[5] + content[7]) / 4;
            const width = Math.max(content[2] - content[0], content[4] - content[6]);
            const height = Math.max(content[5] - content[1], content[7] - content[3]);

            return { x, y, width, height };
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
        const waitOptions = {
            timeout: options.timeout || 5000,
            visible: options.visible !== undefined ? options.visible : true,
            poll: options.poll
        };
        const ok = await this.ensureElementVisible(selector, waitOptions);
        if (!ok) {
            const selDesc = typeof selector === "string" ? selector : JSON.stringify(selector);
            throw new Error(`Element not found: ${selDesc}`);
        }
        const coords = await this.getElementCenter(selector);
        if (!coords) {
            const selDesc2 = typeof selector === "string" ? selector : JSON.stringify(selector);
            throw new Error(`Could not determine element coordinates: ${selDesc2}`);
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
                        // Use CDP Input.synthesizeScrollGesture for native scroll
                        await this.target
                            .send("Input.synthesizeScrollGesture", {
                                x: event.x,
                                y: event.y,
                                xDistance: 0,
                                yDistance: 0
                            })
                            .catch(() => {
                                // Fallback to eval if synthesizeScrollGesture not supported
                                return this.target.eval(`window.scrollTo(${event.x}, ${event.y})`);
                            });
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
