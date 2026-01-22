/**
 * ResizeBrowserAction - Resize the browser window during workflow
 */
import BaseAction from "./baseAction.js";

class ResizeBrowserAction extends BaseAction {
    static id = "resize-browser";
    static title = "Resize Browser";
    static model = [
        { name: "width", type: "number", label: "Width (px)", default: 1280 },
        { name: "height", type: "number", label: "Height (px)", default: 720 },
        { name: "resetPosition", type: "boolean", label: "Reset window position", default: false }
    ];

    async run(context) {
        const { width = 1280, height = 720, resetPosition = false } = this.params;

        console.log(`[Action resize-browser] Resizing browser to ${width}x${height}`);

        try {
            // Get the target and window bounds
            if (!context.target) {
                return {
                    success: false,
                    error: "No target available. Ensure Chrome is launched with debugging enabled."
                };
            }

            // Get current window ID
            const windowInfo = await context.target.send("Browser.getWindowForTarget", {});
            const windowId = windowInfo?.windowId;

            if (!windowId) {
                return {
                    success: false,
                    error: "Could not get window ID from target"
                };
            }

            // Set new bounds
            const bounds = {
                width: Math.round(width),
                height: Math.round(height)
            };

            if (resetPosition) {
                bounds.left = 0;
                bounds.top = 0;
            }

            await context.target.send("Browser.setWindowBounds", {
                windowId,
                bounds
            });

            console.log(`[Action resize-browser] Browser resized successfully`);

            return {
                success: true,
                width: bounds.width,
                height: bounds.height,
                windowId
            };
        } catch (error) {
            console.error(`[Action resize-browser] Error:`, error);
            return {
                success: false,
                error: error.message || "Failed to resize browser"
            };
        }
    }
}

export default ResizeBrowserAction;
