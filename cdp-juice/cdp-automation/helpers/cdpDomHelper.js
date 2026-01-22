/**
 * CDP DOM Helper - Pure CDP methods for common DOM operations
 * Replaces script injection with native CDP calls where possible
 */

class CdpDomHelper {
    constructor(rawWs) {
        this.ws = rawWs;
        this.domEnabled = false;
        this.cssEnabled = false;
    }

    /**
     * Ensure required CDP domains are enabled
     */
    async ensureEnabled() {
        if (!this.domEnabled) {
            try {
                await this.ws.send("DOM.enable", {});
                this.domEnabled = true;
            } catch (e) {
                console.warn("Failed to enable DOM domain:", e.message);
            }
        }
        if (!this.cssEnabled) {
            try {
                await this.ws.send("CSS.enable", {});
                this.cssEnabled = true;
            } catch (e) {
                console.warn("Failed to enable CSS domain:", e.message);
            }
        }
    }

    /**
     * Find element by CSS selector using CDP
     * Returns nodeId or null
     */
    async querySelector(selector) {
        await this.ensureEnabled();

        try {
            // Get root document node
            const docResp = await this.ws.send("DOM.getDocument", { depth: 0 });
            if (!docResp || !docResp.root) return null;

            const rootNodeId = docResp.root.nodeId;

            // Try CDP querySelector first (works for simple selectors)
            try {
                const queryResp = await this.ws.send("DOM.querySelector", {
                    nodeId: rootNodeId,
                    selector: selector
                });

                if (queryResp && queryResp.nodeId) {
                    return queryResp.nodeId;
                }
            } catch (cdpError) {
                // CDP querySelector doesn't support all pseudo-selectors like :last-child
                // Fall through to Runtime method
            }

            // Fallback: Use Runtime.evaluate to find element with complex selector
            const evalResp = await this.ws.send("Runtime.evaluate", {
                expression: `document.querySelector(${JSON.stringify(selector)})`,
                returnByValue: false
            });

            if (
                !evalResp ||
                !evalResp.result ||
                evalResp.result.type === "undefined" ||
                evalResp.result.subtype === "null"
            ) {
                return null;
            }

            // Get nodeId from object
            const pushResp = await this.ws.send("DOM.requestNode", {
                objectId: evalResp.result.objectId
            });

            return pushResp && pushResp.nodeId ? pushResp.nodeId : null;
        } catch (e) {
            console.warn("CDP querySelector failed:", e.message);
            return null;
        }
    }

    /**
     * Check if element exists using CDP
     */
    async elementExists(selector) {
        const nodeId = await this.querySelector(selector);
        return nodeId !== null && nodeId !== 0;
    }

    /**
     * Get element box model (position, size) using CDP
     * Returns {x, y, width, height} or null
     */
    async getElementBox(selector) {
        await this.ensureEnabled();

        try {
            const nodeId = await this.querySelector(selector);
            if (!nodeId) return null;

            const boxResp = await this.ws.send("DOM.getBoxModel", {
                nodeId: nodeId
            });

            if (!boxResp || !boxResp.model) return null;

            // Content quad: [x1, y1, x2, y2, x3, y3, x4, y4]
            const content = boxResp.model.content;
            if (!content || content.length < 8) return null;

            const x1 = content[0];
            const y1 = content[1];
            const x2 = content[2];
            const y2 = content[3];
            const x3 = content[4];
            const y3 = content[5];
            const x4 = content[6];
            const y4 = content[7];

            return {
                x: Math.min(x1, x2, x3, x4),
                y: Math.min(y1, y2, y3, y4),
                width: Math.max(x1, x2, x3, x4) - Math.min(x1, x2, x3, x4),
                height: Math.max(y1, y2, y3, y4) - Math.min(y1, y2, y3, y4),
                centerX: (x1 + x2 + x3 + x4) / 4,
                centerY: (y1 + y2 + y3 + y4) / 4
            };
        } catch (e) {
            console.warn("CDP getElementBox failed:", e.message);
            return null;
        }
    }

    /**
     * Check if element is visible using CDP
     * Checks box model existence (element has dimensions)
     */
    async isElementVisible(selector) {
        const box = await this.getElementBox(selector);
        if (!box) return false;

        // Element is visible if it has dimensions
        return box.width > 0 && box.height > 0;
    }

    /**
     * Get element text content using CDP
     * Returns text content or null
     */
    async getElementText(selector) {
        await this.ensureEnabled();

        try {
            const nodeId = await this.querySelector(selector);
            if (!nodeId) return null;

            // Use Runtime.callFunctionOn to get textContent directly (more reliable)
            const { object } = await this.ws.send("DOM.resolveNode", { nodeId });

            const result = await this.ws.send("Runtime.callFunctionOn", {
                functionDeclaration: "function() { return this.textContent || this.innerText || ''; }",
                objectId: object.objectId,
                returnByValue: true
            });

            if (result && result.result && result.result.value !== undefined) {
                return result.result.value;
            }

            return null;
        } catch (e) {
            console.warn("CDP getElementText failed:", e.message);
            return null;
        }
    }

    /**
     * Get element attribute using CDP
     */
    async getElementAttribute(selector, attribute) {
        await this.ensureEnabled();

        try {
            const nodeId = await this.querySelector(selector);
            if (!nodeId) return null;

            const attrsResp = await this.ws.send("DOM.getAttributes", {
                nodeId: nodeId
            });

            if (!attrsResp || !attrsResp.attributes) return null;

            // Attributes come as [name, value, name, value, ...]
            const attrs = attrsResp.attributes;
            for (let i = 0; i < attrs.length; i += 2) {
                if (attrs[i] === attribute) {
                    return attrs[i + 1];
                }
            }

            return null;
        } catch (e) {
            console.warn("CDP getElementAttribute failed:", e.message);
            return null;
        }
    }

    /**
     * Get computed style for element using CDP
     */
    async getComputedStyle(selector, properties = []) {
        await this.ensureEnabled();

        try {
            const nodeId = await this.querySelector(selector);
            if (!nodeId) return null;

            const styleResp = await this.ws.send("CSS.getComputedStyleForNode", {
                nodeId: nodeId
            });

            if (!styleResp || !styleResp.computedStyle) return null;

            if (properties.length === 0) {
                // Return all styles as object
                const styles = {};
                for (const prop of styleResp.computedStyle) {
                    styles[prop.name] = prop.value;
                }
                return styles;
            } else {
                // Return requested properties
                const result = {};
                for (const prop of styleResp.computedStyle) {
                    if (properties.includes(prop.name)) {
                        result[prop.name] = prop.value;
                    }
                }
                return result;
            }
        } catch (e) {
            console.warn("CDP getComputedStyle failed:", e.message);
            return null;
        }
    }

    /**
     * Check if element is truly visible (has box + not display:none/visibility:hidden)
     */
    async isElementFullyVisible(selector) {
        const box = await this.getElementBox(selector);
        if (!box || box.width === 0 || box.height === 0) {
            return false;
        }

        // Check computed styles
        const styles = await this.getComputedStyle(selector, ["display", "visibility", "opacity"]);

        if (!styles) return false;

        if (styles.display === "none") return false;
        if (styles.visibility === "hidden") return false;
        if (styles.opacity === "0") return false;

        return true;
    }

    /**
     * Cleanup - disable domains
     */
    async disable() {
        try {
            if (this.domEnabled) {
                await this.ws.send("DOM.disable", {});
                this.domEnabled = false;
            }
            if (this.cssEnabled) {
                await this.ws.send("CSS.disable", {});
                this.cssEnabled = false;
            }
        } catch (e) {
            // Ignore cleanup errors
        }
    }
}

module.exports = CdpDomHelper;
