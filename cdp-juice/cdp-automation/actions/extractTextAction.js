/**
 * ExtractTextAction - Extract text from page element and store in global data
 * Useful for:
 * - Scraping data from pages
 * - Extracting values for later validation
 * - Getting dynamic content (prices, names, etc.)
 * - Saving extracted data to SQLite databases
 */
import BaseAction from "./baseAction.js";

class ExtractTextAction extends BaseAction {
    static id = "extract-text";
    static title = "Extract Text";
    static model = [
        { name: "selector", type: "selector", label: "Element selector", required: true },
        { name: "storeAs", type: "text", label: "Store as key", required: true },
        { name: "attribute", type: "text", label: "Attribute (leave empty for text content)" },
        { name: "trim", type: "boolean", label: "Trim whitespace", default: true },
        { name: "saveToDataSource", type: "boolean", label: "Save to data source", default: false },
        { name: "dataSource", type: "text", label: "Data source name (if saving)" },
        { name: "table", type: "text", label: "Table name (SQLite only)" },
        { name: "field", type: "text", label: "Field/column name" }
    ];

    async run(context) {
        const { selector, storeAs, attribute, trim = true, saveToDataSource, dataSource, table, field } = this.params;

        if (!selector || !storeAs) {
            return { success: false, error: "Selector and storeAs key are required" };
        }

        try {
            if (!context.target) {
                return { success: false, error: "No target available" };
            }

            // Wait for element to exist
            if (context.helpers?.waitForElement) {
                const exists = await context.helpers.waitForElement(selector, { timeout: 5000 }, this.params.context);
                if (!exists) {
                    return {
                        success: false,
                        error: `Element not found: ${JSON.stringify(selector)}`
                    };
                }
            }

            // Extract text or attribute using CDP if available (pure CDP, no script injection)
            if (context.cdpDomHelper && typeof selector === "string" && !attribute) {
                try {
                    const text = await context.cdpDomHelper.getElementText(selector);
                    if (text === null || text === undefined) {
                        return {
                            success: false,
                            error: `Could not extract text from element: ${JSON.stringify(selector)}`
                        };
                    }

                    // Store in global data
                    if (!context.data) {
                        context.data = {};
                    }
                    context.data[storeAs] = trim ? text.trim() : text;

                    console.log(`[Action extract-text] Extracted via CDP and stored as '${storeAs}': ${text}`);

                    return {
                        success: true,
                        selector,
                        storeAs,
                        value: text,
                        length: String(text).length,
                        method: "cdp"
                    };
                } catch (cdpError) {
                    console.log("[Action extract-text] CDP method failed, using eval fallback:", cdpError.message);
                }
            }

            // Handle attribute extraction with CDP
            if (context.cdpDomHelper && typeof selector === "string" && attribute) {
                try {
                    const attrValue = await context.cdpDomHelper.getElementAttribute(selector, attribute);
                    if (attrValue === null || attrValue === undefined) {
                        return {
                            success: false,
                            error: `Could not extract attribute '${attribute}' from element: ${JSON.stringify(
                                selector
                            )}`
                        };
                    }

                    // Store in global data
                    if (!context.data) {
                        context.data = {};
                    }
                    context.data[storeAs] = trim ? attrValue.trim() : attrValue;

                    console.log(
                        `[Action extract-text] Extracted attribute '${attribute}' via CDP and stored as '${storeAs}': ${attrValue}`
                    );

                    return {
                        success: true,
                        selector,
                        storeAs,
                        attribute,
                        value: attrValue,
                        length: String(attrValue).length,
                        method: "cdp"
                    };
                } catch (cdpError) {
                    console.log(
                        "[Action extract-text] CDP attribute method failed, using eval fallback:",
                        cdpError.message
                    );
                }
            }

            // Fallback: Extract text or attribute via eval (script injection)
            const extractScript = `
                (function() {
                    const sel = ${JSON.stringify(selector)};
                    const attr = ${JSON.stringify(attribute)};
                    const doTrim = ${trim};
                    
                    // Find element
                    let el;
                    if (typeof sel === 'string') {
                        el = document.querySelector(sel);
                    } else if (sel && sel.selector) {
                        const nodes = document.querySelectorAll(sel.selector);
                        const text = sel.text;
                        const match = sel.match || 'contains';
                        for (const node of nodes) {
                            const txt = (node.textContent || '').trim();
                            if (text) {
                                const a = txt.toLowerCase();
                                const b = String(text).toLowerCase();
                                if (match === 'exact' ? a === b : a.indexOf(b) !== -1) {
                                    el = node;
                                    break;
                                }
                            } else {
                                el = node;
                                break;
                            }
                        }
                    }
                    
                    if (!el) return null;
                    
                    // Get value
                    let value;
                    if (attr) {
                        value = el.getAttribute(attr);
                    } else {
                        value = el.textContent || el.innerText || '';
                    }
                    
                    return doTrim ? (value || '').trim() : value;
                })();
            `;

            const result = await (context.helpers && context.helpers.evalInContext
                ? context.helpers.evalInContext(extractScript, this.params.context)
                : context.target.eval(extractScript));
            const extractedText = result && result.result && result.result.value;

            if (extractedText === null || extractedText === undefined) {
                return {
                    success: false,
                    error: `Could not extract text from element: ${JSON.stringify(selector)}`
                };
            }

            // Store in global data
            if (!context.data) {
                context.data = {};
            }
            context.data[storeAs] = extractedText;

            console.log(`[Action extract-text] Extracted and stored as '${storeAs}': ${extractedText}`);

            // Optionally save to data source
            if (saveToDataSource && dataSource) {
                try {
                    await this.saveToDataSource(context, dataSource, table, field, extractedText);
                    console.log(`[Action extract-text] Saved to data source '${dataSource}'`);
                } catch (saveError) {
                    console.error(`[Action extract-text] Failed to save to data source:`, saveError);
                    return {
                        success: false,
                        error: `Extracted text but failed to save to data source: ${saveError.message}`
                    };
                }
            }

            return {
                success: true,
                selector,
                storeAs,
                value: extractedText,
                length: String(extractedText).length,
                savedToDataSource: saveToDataSource && dataSource ? true : false
            };
        } catch (error) {
            console.error(`[Action extract-text] Error:`, error);
            return {
                success: false,
                error: error.message || "Failed to extract text"
            };
        }
    }

    async saveToDataSource(context, dataSourceName, tableName, fieldName, value) {
        if (!context.dataSourceManager) {
            throw new Error("Data source manager not available in context");
        }

        const manager = context.dataSourceManager;
        const ds = manager.get(dataSourceName);

        if (!ds) {
            throw new Error(`Data source '${dataSourceName}' not found`);
        }

        const connection = await manager.connect(dataSourceName);

        if (ds.type === "sqlite") {
            // For SQLite, insert a new row or update existing
            if (!tableName || !fieldName) {
                throw new Error("Table and field names are required for SQLite data sources");
            }

            // Insert new row with the extracted value
            const timestamp = new Date().toISOString();
            const insertSQL = `INSERT INTO ${tableName} (${fieldName}, extracted_at) VALUES (?, ?)`;

            try {
                await connection.execute(insertSQL, [value, timestamp]);
            } catch (err) {
                // If extracted_at column doesn't exist, try without it
                const fallbackSQL = `INSERT INTO ${tableName} (${fieldName}) VALUES (?)`;
                await connection.execute(fallbackSQL, [value]);
            }
        } else if (ds.type === "json") {
            // For JSON, we can't directly write (read-only)
            // Store in context.data instead and log a warning
            console.warn(`[Action extract-text] JSON data sources are read-only. Value stored in context.data only.`);
            throw new Error("JSON data sources are read-only. Cannot save extracted text.");
        }
    }
}

export default ExtractTextAction;
