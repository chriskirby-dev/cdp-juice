import BaseAction from "./baseAction.js";

class MouseMoveAction extends BaseAction {
    static id = "mouse-move";
    static title = "Mouse Move / Hover";
    static model = [
        {
            name: "mode",
            type: "select",
            options: ["element", "coordinates"],
            default: "element",
            required: true,
            label: "Mode"
        },
        {
            name: "selector",
            type: "selector",
            label: "Element Selector",
            description: "Element to hover over (element mode)"
        },
        { name: "x", type: "number", label: "X Coordinate", description: "X position (coordinates mode)" },
        { name: "y", type: "number", label: "Y Coordinate", description: "Y position (coordinates mode)" },
        {
            name: "humanLike",
            type: "boolean",
            default: true,
            label: "Human-like movement",
            description: "Use bezier curves and jitter"
        },
        { name: "duration", type: "number", default: 300, label: "Duration (ms)", description: "Movement duration" },
        {
            name: "offsetX",
            type: "number",
            default: 0,
            label: "X Offset",
            description: "Offset from element center (element mode)"
        },
        {
            name: "offsetY",
            type: "number",
            default: 0,
            label: "Y Offset",
            description: "Offset from element center (element mode)"
        },
        { name: "timeout", type: "number", default: 10000, label: "Timeout (ms)", description: "Element wait timeout" }
    ];

    constructor(params = {}) {
        super(params);
    }

    async run(context) {
        const {
            mode = "element",
            selector,
            x,
            y,
            humanLike = true,
            duration = 300,
            offsetX = 0,
            offsetY = 0,
            timeout = 10000
        } = this.params;

        console.log(`[Action mouse-move] Mode: ${mode}`);

        try {
            if (mode === "element") {
                // Move to element
                if (!selector) {
                    return { success: false, error: "Selector required for element mode" };
                }

                console.log(`[Action mouse-move] Moving to element: ${JSON.stringify(selector)}`);

                // Use helper if available
                if (context.helpers && context.helpers.hover) {
                    await context.helpers.hover(selector, { timeout }, this.params.context);
                    return { success: true, mode: "element", selector };
                }

                // Fallback: use simulator directly
                if (context.simulator) {
                    // Wait for element
                    if (context.simulator.waitForElement) {
                        await context.simulator.waitForElement(selector, { timeout });
                    }

                    // Get element center using CDP if available (pure CDP, no script injection)
                    let targetX, targetY;
                    if (context.cdpDomHelper && typeof selector === "string") {
                        try {
                            const box = await context.cdpDomHelper.getElementBox(selector);
                            if (box) {
                                targetX = box.centerX + offsetX;
                                targetY = box.centerY + offsetY;
                                console.log(
                                    `[Action mouse-move] Got element position via CDP: (${targetX}, ${targetY})`
                                );
                            } else {
                                return { success: false, error: "Element not found (CDP)" };
                            }
                        } catch (cdpError) {
                            console.log("[Action mouse-move] CDP method failed, using fallback:", cdpError.message);
                            // Fall through to other methods
                        }
                    }

                    // Fallback methods if CDP didn't work
                    if (targetX === undefined) {
                        if (context.simulator && context.simulator.getElementCenter) {
                            const center = await context.simulator.getElementCenter(selector);
                            targetX = center.x + offsetX;
                            targetY = center.y + offsetY;
                        } else {
                            // Use CDP DOM.getBoxModel (no script injection)
                            try {
                                await context.target.enable("DOM");
                                const { root } = await context.target.send("DOM.getDocument", { depth: 0 });
                                const selectorStr = typeof selector === "string" ? selector : selector.selector;
                                const { nodeId } = await context.target.send("DOM.querySelector", {
                                    nodeId: root.nodeId,
                                    selector: selectorStr
                                });
                                if (nodeId) {
                                    const boxModel = await context.target.send("DOM.getBoxModel", { nodeId });
                                    if (boxModel && boxModel.model && boxModel.model.content) {
                                        const content = boxModel.model.content;
                                        const x = (content[0] + content[2] + content[4] + content[6]) / 4;
                                        const y = (content[1] + content[3] + content[5] + content[7]) / 4;
                                        targetX = x + offsetX;
                                        targetY = y + offsetY;
                                    }
                                } else {
                                    return { success: false, error: "Element not found" };
                                }
                            } catch (e) {
                                // Fallback to eval if CDP approach fails
                                const coords = await context.target.eval(`
                                (function() {
                                    const sel = ${JSON.stringify(selector)};
                                    const selectorStr = typeof sel === 'string' ? sel : sel.selector;
                                    const el = document.querySelector(selectorStr);
                                    if (!el) return null;
                                    const rect = el.getBoundingClientRect();
                                    return {
                                        x: rect.left + rect.width / 2,
                                        y: rect.top + rect.height / 2
                                    };
                                })()
                            `);
                                const result = coords && coords.result && coords.result.value;
                                if (!result) {
                                    return { success: false, error: "Element not found" };
                                }
                                targetX = result.x + offsetX;
                                targetY = result.y + offsetY;
                            }
                        }
                    }

                    // Move mouse
                    await context.simulator.moveMouse(targetX, targetY, {
                        humanLike,
                        duration
                    });

                    console.log(`[Action mouse-move] ✓ Moved to element at (${targetX}, ${targetY})`);
                    return { success: true, mode: "element", selector, x: targetX, y: targetY };
                }

                return { success: false, error: "No simulator or helper available" };
            } else if (mode === "coordinates") {
                // Move to coordinates
                if (x === undefined || y === undefined) {
                    return { success: false, error: "X and Y coordinates required for coordinates mode" };
                }

                console.log(`[Action mouse-move] Moving to coordinates: (${x}, ${y})`);

                if (context.simulator) {
                    await context.simulator.moveMouse(x, y, {
                        humanLike,
                        duration
                    });

                    console.log(`[Action mouse-move] ✓ Moved to (${x}, ${y})`);
                    return { success: true, mode: "coordinates", x, y };
                }

                return { success: false, error: "No simulator available" };
            } else {
                return { success: false, error: `Unknown mode: ${mode}` };
            }
        } catch (error) {
            console.error(`[Action mouse-move] Error:`, error);
            return {
                success: false,
                error: error.message || "Failed to move mouse"
            };
        }
    }
}

export default MouseMoveAction;
