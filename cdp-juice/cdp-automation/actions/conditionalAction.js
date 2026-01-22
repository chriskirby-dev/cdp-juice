import BaseAction from "./baseAction.js";

class ConditionalAction extends BaseAction {
    static id = "conditional";
    static title = "If/Else Condition";
    static model = [
        {
            name: "conditionType",
            type: "enum",
            required: true,
            label: "Condition Type",
            options: [
                "elementExists",
                "elementVisible",
                "elementText",
                "elementAttribute",
                "elementCount",
                "urlContains",
                "urlEquals",
                "dataValue"
            ]
        },
        { name: "selector", type: "string", label: "Selector (if checking element)" },
        { name: "attribute", type: "string", label: "Attribute name (if checking attribute)" },
        { name: "dataPath", type: "string", label: "Data path (if checking data, e.g., {{source.field}})" },
        {
            name: "operator",
            type: "enum",
            required: true,
            label: "Comparison Operator",
            options: [
                "equals",
                "notEquals",
                "contains",
                "notContains",
                "startsWith",
                "endsWith",
                "greaterThan",
                "lessThan",
                "greaterOrEqual",
                "lessOrEqual",
                "matches",
                "isEmpty",
                "isNotEmpty"
            ]
        },
        { name: "expectedValue", type: "string", label: "Expected Value (for comparison)" },
        { name: "caseSensitive", type: "boolean", default: false, label: "Case Sensitive" },
        { name: "ifTrue", type: "json", label: "Actions to run if TRUE (JSON array)", default: [] },
        { name: "ifFalse", type: "json", label: "Actions to run if FALSE (JSON array)", default: [] },
        { name: "timeout", type: "number", default: 5000, label: "Timeout (ms) for element checks" }
    ];

    constructor(params = {}) {
        super(params);
    }

    async run(context) {
        console.log("[Action conditional] params=", this.params);
        const {
            conditionType,
            selector,
            attribute,
            dataPath,
            operator,
            expectedValue,
            caseSensitive = false,
            ifTrue = [],
            ifFalse = [],
            timeout = 5000
        } = this.params;

        let actualValue;
        let conditionResult = false;

        try {
            // Get the actual value based on condition type
            switch (conditionType) {
                case "elementExists":
                    actualValue = await this.checkElementExists(context, selector, timeout);
                    conditionResult = this.compare(actualValue, true, "equals");
                    break;

                case "elementVisible":
                    actualValue = await this.checkElementVisible(context, selector, timeout);
                    conditionResult = this.compare(actualValue, true, "equals");
                    break;

                case "elementText":
                    actualValue = await this.getElementText(context, selector);
                    conditionResult = this.compare(actualValue, expectedValue, operator, caseSensitive);
                    break;

                case "elementAttribute":
                    actualValue = await this.getElementAttribute(context, selector, attribute);
                    conditionResult = this.compare(actualValue, expectedValue, operator, caseSensitive);
                    break;

                case "elementCount":
                    actualValue = await this.getElementCount(context, selector);
                    conditionResult = this.compare(actualValue, parseInt(expectedValue), operator);
                    break;

                case "urlContains":
                    actualValue = await this.getCurrentUrl(context);
                    conditionResult = this.compare(actualValue, expectedValue, "contains", caseSensitive);
                    break;

                case "urlEquals":
                    actualValue = await this.getCurrentUrl(context);
                    conditionResult = this.compare(actualValue, expectedValue, "equals", caseSensitive);
                    break;

                case "dataValue":
                    actualValue = this.resolveDataPath(context, dataPath);
                    conditionResult = this.compare(actualValue, expectedValue, operator, caseSensitive);
                    break;

                default:
                    throw new Error(`Unknown condition type: ${conditionType}`);
            }

            console.log(
                `[Conditional] ${conditionType}: actualValue="${actualValue}", expected="${expectedValue}", operator="${operator}", result=${conditionResult}`
            );

            // Execute the appropriate branch
            if (conditionResult && ifTrue.length > 0) {
                console.log("[Conditional] Condition is TRUE, executing ifTrue branch");
                await this.executeBranch(context, ifTrue);
            } else if (!conditionResult && ifFalse.length > 0) {
                console.log("[Conditional] Condition is FALSE, executing ifFalse branch");
                await this.executeBranch(context, ifFalse);
            } else {
                console.log(
                    `[Conditional] Condition is ${
                        conditionResult ? "TRUE" : "FALSE"
                    }, but no actions defined for this branch`
                );
            }

            return {
                success: true,
                conditionResult,
                actualValue,
                expectedValue
            };
        } catch (error) {
            console.error("[Conditional] Error evaluating condition:", error);
            return {
                success: false,
                error: error.message,
                conditionResult: false
            };
        }
    }

    async checkElementExists(context, selector, timeout) {
        if (!context.simulator) return false;
        try {
            return await context.simulator.waitForElement(selector, {
                timeout,
                requireVisible: false
            });
        } catch {
            return false;
        }
    }

    async checkElementVisible(context, selector, timeout) {
        if (!context.simulator) return false;
        try {
            return await context.simulator.waitForElement(selector, {
                timeout,
                requireVisible: true
            });
        } catch {
            return false;
        }
    }

    async getElementText(context, selector) {
        if (!context.target) return "";
        try {
            const result = await context.target.eval(`
                (function() {
                    const el = document.querySelector(${JSON.stringify(selector)});
                    return el ? el.textContent.trim() : "";
                })()
            `);
            return result || "";
        } catch {
            return "";
        }
    }

    async getElementAttribute(context, selector, attribute) {
        if (!context.target) return "";
        try {
            const result = await context.target.eval(`
                (function() {
                    const el = document.querySelector(${JSON.stringify(selector)});
                    return el ? el.getAttribute(${JSON.stringify(attribute)}) : "";
                })()
            `);
            return result || "";
        } catch {
            return "";
        }
    }

    async getElementCount(context, selector) {
        if (!context.target) return 0;
        try {
            const result = await context.target.eval(`
                (function() {
                    return document.querySelectorAll(${JSON.stringify(selector)}).length;
                })()
            `);
            return result || 0;
        } catch {
            return 0;
        }
    }

    async getCurrentUrl(context) {
        if (!context.target) return "";
        try {
            const result = await context.target.eval(`window.location.href`);
            return result || "";
        } catch {
            return "";
        }
    }

    resolveDataPath(context, dataPath) {
        // Handle {{source.field}} format
        if (!dataPath) return "";

        const match = dataPath.match(/\{\{([^}]+)\}\}/);
        if (match) {
            const path = match[1];
            const parts = path.split(".");

            if (context.data && parts.length >= 2) {
                const source = parts[0];
                const field = parts.slice(1).join(".");

                if (context.data[source]) {
                    return this.getNestedValue(context.data[source], field);
                }
            }
        }
        return dataPath;
    }

    getNestedValue(obj, path) {
        const parts = path.split(".");
        let value = obj;
        for (const part of parts) {
            if (value && typeof value === "object" && part in value) {
                value = value[part];
            } else {
                return undefined;
            }
        }
        return value;
    }

    compare(actual, expected, operator, caseSensitive = false) {
        // Convert to strings for text comparisons if needed
        let actualStr = String(actual);
        let expectedStr = String(expected);

        if (!caseSensitive && typeof actual === "string" && typeof expected === "string") {
            actualStr = actualStr.toLowerCase();
            expectedStr = expectedStr.toLowerCase();
        }

        switch (operator) {
            case "equals":
                return actual == expected;

            case "notEquals":
                return actual != expected;

            case "contains":
                return actualStr.includes(expectedStr);

            case "notContains":
                return !actualStr.includes(expectedStr);

            case "startsWith":
                return actualStr.startsWith(expectedStr);

            case "endsWith":
                return actualStr.endsWith(expectedStr);

            case "greaterThan":
                return parseFloat(actual) > parseFloat(expected);

            case "lessThan":
                return parseFloat(actual) < parseFloat(expected);

            case "greaterOrEqual":
                return parseFloat(actual) >= parseFloat(expected);

            case "lessOrEqual":
                return parseFloat(actual) <= parseFloat(expected);

            case "matches":
                try {
                    const regex = new RegExp(expectedStr, caseSensitive ? "" : "i");
                    return regex.test(actualStr);
                } catch {
                    return false;
                }

            case "isEmpty":
                return !actual || actualStr.length === 0;

            case "isNotEmpty":
                return actual && actualStr.length > 0;

            default:
                return false;
        }
    }

    async executeBranch(context, actions) {
        const { get: getAction } = await import("./registry.js");

        for (const actionConfig of actions) {
            const ActionClass = registry.getAction(actionConfig.action);
            if (!ActionClass) {
                console.warn(`[Conditional] Unknown action: ${actionConfig.action}`);
                continue;
            }

            const actionInstance = new ActionClass(actionConfig.params);
            await actionInstance.run(context);
        }
    }
}

export default ConditionalAction;
