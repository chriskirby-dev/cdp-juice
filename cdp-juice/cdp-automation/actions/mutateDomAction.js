import BaseAction from "./baseAction.js";

class MutateDomAction extends BaseAction {
    static id = "mutateDom";
    static title = "Mutate DOM Element";
    static model = [
        { name: "selector", type: "selector", required: true, description: "CSS selector for target element" },
        {
            name: "operation",
            type: "enum",
            options: [
                "setAttribute",
                "removeAttribute",
                "setProperty",
                "setInnerHTML",
                "setTextContent",
                "addClass",
                "removeClass",
                "setStyle"
            ],
            required: true,
            description: "Type of DOM mutation to perform"
        },
        {
            name: "attribute",
            type: "string",
            required: false,
            description: "Attribute name (for setAttribute/removeAttribute)"
        },
        { name: "property", type: "string", required: false, description: "Property name (for setProperty/setStyle)" },
        { name: "value", type: "string", required: false, description: "Value to set" },
        { name: "className", type: "string", required: false, description: "Class name (for addClass/removeClass)" },
        { name: "html", type: "string", required: false, description: "HTML content (for setInnerHTML)" },
        { name: "text", type: "string", required: false, description: "Text content (for setTextContent)" }
    ];

    constructor(params = {}) {
        super(params);
    }

    static describe(data) {
        if (!data) return "Mutate DOM";
        const sel = (() => {
            if (!data.selector) return "[selector]";
            if (typeof data.selector === "string") return data.selector;
            if (typeof data.selector === "object") return data.selector.selector || data.selector.text || "[selector]";
            return String(data.selector);
        })();

        const op = data.operation || "mutate";
        switch (op) {
            case "setAttribute":
                return `${sel} set ${data.attribute}=${data.value || ""}`.trim();
            case "removeAttribute":
                return `${sel} remove ${data.attribute || "attribute"}`.trim();
            case "setProperty":
                return `${sel} set ${data.property}=${data.value || ""}`.trim();
            case "setInnerHTML":
                return `${sel} set innerHTML (${(data.html || "").length} chars)`;
            case "setTextContent":
                return `${sel} set text "${String(data.text || "").slice(0, 40)}"`;
            case "addClass":
                return `${sel} add class ${data.className || ""}`.trim();
            case "removeClass":
                return `${sel} remove class ${data.className || ""}`.trim();
            case "setStyle":
                return `${sel} set style ${data.property || ""}:${data.value || ""}`.trim();
            default:
                return `${sel} ${op}`;
        }
    }

    async run(context) {
        console.log("[Action mutateDom] params=", this.params);

        if (!context || !this.params.selector) {
            return { success: false, error: "missing context or selector" };
        }

        const target = context.target || context.globalTarget;
        if (!target) {
            return { success: false, error: "no target available" };
        }

        try {
            const selector = this.params.selector;
            const operation = this.params.operation;

            // Enable DOM domain
            await target.enable("DOM");
            const { root } = await target.send("DOM.getDocument", { depth: 0 });

            // Find the element node ID
            const { nodeId } = await target.send("DOM.querySelector", {
                nodeId: root.nodeId,
                selector: selector
            });

            if (!nodeId) {
                return { success: false, error: `Element not found: ${selector}` };
            }

            // Perform the mutation using CDP
            let result = { success: true };

            switch (operation) {
                case "setAttribute":
                    if (!this.params.attribute) {
                        return { success: false, error: "attribute name required for setAttribute" };
                    }
                    await target.send("DOM.setAttributeValue", {
                        nodeId: nodeId,
                        name: this.params.attribute,
                        value: this.params.value || ""
                    });
                    result.attribute = this.params.attribute;
                    result.value = this.params.value;
                    break;

                case "removeAttribute":
                    if (!this.params.attribute) {
                        return { success: false, error: "attribute name required for removeAttribute" };
                    }
                    await target.send("DOM.removeAttribute", {
                        nodeId: nodeId,
                        name: this.params.attribute
                    });
                    result.attribute = this.params.attribute;
                    break;

                case "setProperty":
                case "setInnerHTML":
                case "setTextContent":
                case "addClass":
                case "removeClass":
                case "setStyle":
                    // For operations that don't have direct CDP equivalents, use DOM.setOuterHTML or callFunctionOn
                    const { object } = await target.send("DOM.resolveNode", { nodeId });

                    let functionDeclaration;
                    if (operation === "setProperty") {
                        if (!this.params.property) {
                            return { success: false, error: "property name required for setProperty" };
                        }
                        functionDeclaration = `function() { this[${JSON.stringify(
                            this.params.property
                        )}] = ${JSON.stringify(this.params.value)}; return { success: true, property: ${JSON.stringify(
                            this.params.property
                        )}, value: ${JSON.stringify(this.params.value)} }; }`;
                    } else if (operation === "setInnerHTML") {
                        if (this.params.html === undefined) {
                            return { success: false, error: "html content required for setInnerHTML" };
                        }
                        functionDeclaration = `function() { this.innerHTML = ${JSON.stringify(
                            this.params.html
                        )}; return { success: true, htmlLength: this.innerHTML.length }; }`;
                    } else if (operation === "setTextContent") {
                        if (this.params.text === undefined) {
                            return { success: false, error: "text content required for setTextContent" };
                        }
                        functionDeclaration = `function() { this.textContent = ${JSON.stringify(
                            this.params.text
                        )}; return { success: true, textLength: this.textContent.length }; }`;
                    } else if (operation === "addClass") {
                        if (!this.params.className) {
                            return { success: false, error: "className required for addClass" };
                        }
                        functionDeclaration = `function() { this.classList.add(${JSON.stringify(
                            this.params.className
                        )}); return { success: true, className: ${JSON.stringify(
                            this.params.className
                        )}, classes: Array.from(this.classList) }; }`;
                    } else if (operation === "removeClass") {
                        if (!this.params.className) {
                            return { success: false, error: "className required for removeClass" };
                        }
                        functionDeclaration = `function() { this.classList.remove(${JSON.stringify(
                            this.params.className
                        )}); return { success: true, className: ${JSON.stringify(
                            this.params.className
                        )}, classes: Array.from(this.classList) }; }`;
                    } else if (operation === "setStyle") {
                        if (!this.params.property) {
                            return { success: false, error: "property name required for setStyle" };
                        }
                        functionDeclaration = `function() { this.style[${JSON.stringify(
                            this.params.property
                        )}] = ${JSON.stringify(
                            this.params.value || ""
                        )}; return { success: true, property: ${JSON.stringify(
                            this.params.property
                        )}, value: ${JSON.stringify(this.params.value)} }; }`;
                    }

                    const callResult = await target.send("Runtime.callFunctionOn", {
                        functionDeclaration,
                        objectId: object.objectId,
                        returnByValue: true
                    });

                    if (callResult.result && callResult.result.value) {
                        result = callResult.result.value;
                    }
                    break;

                default:
                    return { success: false, error: `Unknown operation: ${operation}` };
            }

            console.log("[Action mutateDom] result=", result);
            return { success: true, detail: result };
        } catch (err) {
            console.error("[Action mutateDom] error:", err);
            return { success: false, error: err.message };
        }
    }
}

export default MutateDomAction;
