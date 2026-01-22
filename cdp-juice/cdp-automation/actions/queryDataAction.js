import BaseAction from "./baseAction.js";

class QueryDataAction extends BaseAction {
    static id = "queryData";
    static title = "Query Data Source";
    static model = [
        { name: "dataSource", type: "string", required: true, description: "Name of the data source to query" },
        { name: "query", type: "string", required: true, description: "SQL query or JSONPath for data source" },
        {
            name: "params",
            type: "array",
            required: false,
            description: "Query parameters (for SQL prepared statements)"
        },
        {
            name: "storeAs",
            type: "string",
            required: true,
            description: "Variable name to store results in context.data"
        }
    ];

    constructor(params = {}) {
        super(params);
    }

    async run(context) {
        console.log("[Action queryData] params=", this.params);

        if (!context || !context.dataSourceManager) {
            return { success: false, error: "No data source manager available in context" };
        }

        const { dataSource, query, params, storeAs } = this.params;

        if (!dataSource || !query || !storeAs) {
            return { success: false, error: "dataSource, query, and storeAs are required" };
        }

        try {
            const manager = context.dataSourceManager;

            // Execute query
            const result = await manager.query(dataSource, query, params || []);

            if (!result.success) {
                return { success: false, error: result.error || "Query failed" };
            }

            // Store results in context
            if (!context.data) {
                context.data = {};
            }

            context.data[storeAs] = result.rows;

            console.log(`[Action queryData] Stored ${result.count} rows as '${storeAs}'`);

            return {
                success: true,
                rowCount: result.count,
                storedAs: storeAs,
                detail: `Queried ${result.count} rows from ${dataSource}`
            };
        } catch (err) {
            console.error("[Action queryData] error:", err);
            return { success: false, error: err.message };
        }
    }
}

export default QueryDataAction;
