import express from "express";
import bodyParser from "body-parser";
import fs from "fs";
import path from "path";
import { pathToFileURL, fileURLToPath } from "url";
import WebSocket from "ws";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Simple file logging to help diagnose startup/runtime failures
const logFile = path.join(__dirname, "server.log");
function logToFile(msg) {
    try {
        fs.appendFileSync(logFile, `[${new Date().toISOString()}] ${msg}\n`);
    } catch (e) {
        /* ignore */
    }
}
const _origConsoleLog = console.log.bind(console);
const _origConsoleErr = console.error.bind(console);
console.log = function () {
    try {
        _origConsoleLog.apply(null, arguments);
        logToFile(Array.from(arguments).join(" "));
    } catch (e) {}
};
console.error = function () {
    try {
        _origConsoleErr.apply(null, arguments);
        logToFile(
            "ERROR: " +
                Array.from(arguments)
                    .map((a) => (a && a.stack ? a.stack : String(a)))
                    .join(" ")
        );
    } catch (e) {}
};

process.on("uncaughtException", (err) => {
    console.error("uncaughtException", err && err.stack ? err.stack : String(err));
    // keep a copy
    try {
        fs.appendFileSync(path.join(__dirname, "server.err.log"), (err && err.stack ? err.stack : String(err)) + "\n");
    } catch (e) {}
    process.exit(1);
});
process.on("unhandledRejection", (reason) => {
    console.error("unhandledRejection", reason);
    try {
        fs.appendFileSync(path.join(__dirname, "server.err.log"), "unhandledRejection: " + String(reason) + "\n");
    } catch (e) {}
});

const app = express();
const root = path.join(__dirname);
const workflowsDir = path.join(root, "workflows");

app.use(bodyParser.json({ limit: "1mb" }));
app.use(express.static(path.join(root, "public")));

// Initialize Data Source Manager
const DataSourceManagerModule = await import(pathToFileURL(path.join(root, "datasources", "manager.js")).href);
const DataSourceManager = DataSourceManagerModule.default;
const dataSourceManager = new DataSourceManager();
console.log("[Server] Data Source Manager initialized");

// SQLite manager for schema operations
import SQLiteManager from "./sqlite-manager/index.js";

// Simple actions registry loader
const actionsRegistry = await import(pathToFileURL(path.join(root, "actions", "registry.js")).href);

app.get("/api/actions", (req, res) => {
    const list = actionsRegistry.list().map((a) => ({ id: a.id, title: a.title, model: a.model }));
    res.json(list);
});

// Describe action params using server-side action class if it exposes a static `describe` method
app.post("/api/actions/:id/describe", async (req, res) => {
    try {
        const id = req.params.id;
        const ActionClass = actionsRegistry.getAction(id);
        if (!ActionClass) return res.status(404).json({ error: "action not found" });

        if (typeof ActionClass.describe !== "function") {
            return res.json({ text: null });
        }

        // Allow describe to be sync or async
        let text = await Promise.resolve(ActionClass.describe(req.body || {}));
        if (text === undefined || text === null) text = "";
        res.json({ text: String(text) });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get("/api/fields", async (req, res) => {
    // load all field templates from ./fields
    const fieldsDir = path.join(root, "fields");
    try {
        if (!fs.existsSync(fieldsDir)) return res.json([]);
        const files = fs.readdirSync(fieldsDir).filter((f) => f.endsWith(".js"));
        const templates = await Promise.all(
            files.map(async (f) => {
                try {
                    const mod = await import(pathToFileURL(path.join(fieldsDir, f)).href);
                    return mod.default;
                } catch (e) {
                    return null;
                }
            })
        );
        const results = templates.filter(Boolean).map((t) => ({ id: t.id, title: t.title, model: t.model }));
        res.json(results);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get("/api/workflows", (req, res) => {
    fs.readdir(workflowsDir, (err, files) => {
        if (err) return res.status(500).json({ error: err.message });
        const jsonFiles = files.filter((f) => f.endsWith(".json"));
        res.json(jsonFiles);
    });
});

// Launch Chrome and open our target page, return basic info
app.get("/api/launch", async (req, res) => {
    const context = { cdp: null };
    try {
        const launcherPath = path.join(__dirname, "..", "src", "cdp", "launcher.js");
        if (fs.existsSync(launcherPath)) {
            const launcherMod = await import(pathToFileURL(launcherPath).href);
            const port = 9222 + Math.floor(Math.random() * 1000);
            const launchInfo = launcherMod.launchChromeWithDebug([], { port });

            // Store the port globally
            globalChromePort = port;

            // wait for CDP to become available
            const versionUrl = `http://127.0.0.1:${port}/json/version`;
            let version = null;
            const start = Date.now();
            while (Date.now() - start < 8000) {
                try {
                    const r = await fetch(versionUrl);
                    if (r.ok) {
                        version = await r.json();
                        break;
                    }
                } catch (e) {}
                await new Promise((r) => setTimeout(r, 200));
            }

            // open a new tab pointing to our test page
            const localUi = `http://127.0.0.1:${process.env.PORT || 3001}/target.html`;
            try {
                await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(localUi)}`).catch(() => {});
            } catch (e) {}

            context.cdp = { port, launchInfo, version };
            // try get list
            let targets = [];
            try {
                const r = await fetch(`http://127.0.0.1:${port}/json/list`);
                if (r.ok) targets = await r.json();
            } catch (e) {}
            // If targets found, try to attach a raw CDP websocket for inspector functionality
            try {
                const pageTarget =
                    (targets && targets.find((t) => t.type === "page" && t.webSocketDebuggerUrl)) ||
                    (targets && targets[0]);
                if (pageTarget && pageTarget.webSocketDebuggerUrl) {
                    const wsUrl = pageTarget.webSocketDebuggerUrl;
                    const ws = new WebSocket(wsUrl);
                    // minimal RPC wrapper
                    let nextId = 1;
                    const pending = new Map();
                    const evtHandlers = [];
                    ws.on("message", (data) => {
                        try {
                            const msg = JSON.parse(data.toString());
                            if (msg.id && pending.has(msg.id)) {
                                const p = pending.get(msg.id);
                                pending.delete(msg.id);
                                p.resolve(msg);
                            } else if (msg.method) {
                                // domain event
                                for (const h of evtHandlers) {
                                    try {
                                        h(msg.method, msg.params);
                                    } catch (e) {}
                                }
                            }
                        } catch (e) {}
                    });
                    // expose simple send/enable/on/off
                    const chromeWs = {
                        send: (method, params) => {
                            return new Promise((resolve, reject) => {
                                try {
                                    const id = nextId++;
                                    pending.set(id, { resolve, reject });
                                    ws.send(JSON.stringify({ id, method, params }));
                                } catch (e) {
                                    reject(e);
                                }
                            });
                        },
                        enable: async (domain) => {
                            try {
                                await chromeWs.send(domain + ".enable", {});
                            } catch (e) {}
                        },
                        on: (ev, handler) => {
                            evtHandlers.push(handler);
                        },
                        off: (ev, handler) => {
                            const i = evtHandlers.indexOf(handler);
                            if (i >= 0) evtHandlers.splice(i, 1);
                        },
                        hook: (ev, handler) => {
                            evtHandlers.push(handler);
                        },
                        unhook: (ev, handler) => {
                            const i = evtHandlers.indexOf(handler);
                            if (i >= 0) evtHandlers.splice(i, 1);
                        }
                    };
                    // wait for open
                    await new Promise((resolve, reject) => {
                        const to = setTimeout(() => reject(new Error("ws open timeout")), 5000);
                        ws.on("open", () => {
                            clearTimeout(to);
                            resolve();
                        });
                        ws.on("error", (err) => {
                            clearTimeout(to);
                            reject(err);
                        });
                    });
                    // enable runtime to get events
                    try {
                        await chromeWs.send("Runtime.enable", {});
                    } catch (e) {}
                    globalRawWs = chromeWs;
                    globalTarget = { webSocketDebuggerUrl: wsUrl, info: pageTarget };
                }
            } catch (e) {
                console.warn("failed to attach raw ws on launch", e && e.message);
            }

            return res.json({ ok: true, cdp: context.cdp, targets });
        }
    } catch (err) {
        return res.status(500).json({ ok: false, error: String(err) });
    }
    return res.status(500).json({ ok: false, error: "launcher not found" });
});

app.get("/api/workflows/:name", (req, res) => {
    const f = path.join(workflowsDir, req.params.name);
    fs.readFile(f, "utf8", (err, data) => {
        if (err) return res.status(404).json({ error: "not found" });
        res.setHeader("content-type", "application/json");
        res.send(data);
    });
});

app.post("/api/workflows", (req, res) => {
    const wf = req.body;
    const name = wf.name || `workflow-${Date.now()}.json`;
    const f = path.join(workflowsDir, name);
    fs.writeFile(f, JSON.stringify(wf, null, 2), (err) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ ok: true, name });
    });
});

// receive recorded events from instrumented page
app.post("/api/record", (req, res) => {
    // simple append file for demo
    const events = req.body;
    const f = path.join(workflowsDir, `record-${Date.now()}.json`);
    fs.writeFile(f, JSON.stringify(events, null, 2), (err) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ ok: true, file: path.basename(f) });
    });
});

// Data Source API endpoints
app.get("/api/datasources", (req, res) => {
    try {
        const sources = dataSourceManager.list();
        res.json({ sources });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post("/api/datasources", (req, res) => {
    try {
        const { name, type, config } = req.body;
        if (!name || !type) {
            return res.status(400).json({ error: "name and type are required" });
        }
        const result = dataSourceManager.register(name, { type, ...config });
        res.json(result);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete("/api/datasources/:name", (req, res) => {
    try {
        const result = dataSourceManager.unregister(req.params.name);
        res.json(result);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post("/api/datasources/:name/test", async (req, res) => {
    try {
        const connection = await dataSourceManager.connect(req.params.name);
        const isValid = await connection.test();
        res.json({ success: isValid });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post("/api/datasources/:name/query", async (req, res) => {
    try {
        const { query, params } = req.body;
        if (query === undefined || query === null) {
            return res.status(400).json({ error: "query is required" });
        }
        const result = await dataSourceManager.query(req.params.name, query, params || []);
        res.json(result);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post("/api/datasources/:name/update", async (req, res) => {
    try {
        const { data } = req.body;
        if (!data) {
            return res.status(400).json({ error: "data is required" });
        }

        const connection = await dataSourceManager.connect(req.params.name);

        // Only JSON sources support save method
        if (typeof connection.save !== "function") {
            return res.status(400).json({ error: "This data source type does not support updates" });
        }

        await connection.save(data);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post("/api/datasources/:name/set-property", async (req, res) => {
    try {
        const { path, value, type, evaluateJs } = req.body;
        if (!path) {
            return res.status(400).json({ error: "path is required" });
        }
        if (value === undefined || value === null) {
            return res.status(400).json({ error: "value is required" });
        }

        const connection = await dataSourceManager.connect(req.params.name);

        // Only JSON sources support setProperty method
        if (typeof connection.setProperty !== "function") {
            return res.status(400).json({ error: "This data source type does not support property updates" });
        }

        const result = await connection.setProperty(path, value, type || "string", evaluateJs || false);
        res.json(result);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// SQLite schema management: create table, add column, drop column (best-effort)
app.post("/api/datasources/:name/sqlite/create-table", async (req, res) => {
    try {
        const { table, columns, ifNotExists } = req.body;
        if (!table || !Array.isArray(columns) || columns.length === 0) {
            return res.status(400).json({ error: "table and columns[] are required" });
        }

        const connection = await dataSourceManager.connect(req.params.name);
        if (!connection) {
            return res.status(400).json({ error: "Data source not found or not available" });
        }

        // Use SQLiteManager if possible (wraps better-sqlite3 or sqliteSource)
        try {
            const sqliteMgr = SQLiteManager.fromConnection(connection);

            // createTable expects columns array with {name,type,notNull,default,primary}
            const result = sqliteMgr.createTable(table, columns, { ifNotExists: !!ifNotExists });
            // Reconstruct SQL for response parity
            const defs = columns.map((c) => {
                let def = `${c.name} ${c.type}`;
                if (c.notNull) def += " NOT NULL";
                if (c.default !== undefined) def += ` DEFAULT ${c.default}`;
                if (c.primary) def += " PRIMARY KEY";
                return def;
            });
            const sql = `CREATE TABLE ${ifNotExists ? "IF NOT EXISTS " : ""}${table} (${defs.join(", ")})`;
            res.json({ success: true, sql, result });
        } catch (err) {
            // Fallback: if connection exposes execute, attempt raw SQL
            if (connection && typeof connection.execute === "function") {
                const defs = columns.map((c) => {
                    let def = `${c.name} ${c.type}`;
                    if (c.notNull) def += " NOT NULL";
                    if (c.default !== undefined) def += ` DEFAULT ${c.default}`;
                    if (c.primary) def += " PRIMARY KEY";
                    return def;
                });
                const sql = `CREATE TABLE ${ifNotExists ? "IF NOT EXISTS " : ""}${table} (${defs.join(", ")})`;
                const result = await connection.execute(sql);
                return res.json({ success: true, sql, result, fallback: true });
            }
            throw err;
        }
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post("/api/datasources/:name/sqlite/add-column", async (req, res) => {
    try {
        const { table, column } = req.body;
        if (!table || !column || !column.name || !column.type) {
            return res.status(400).json({ error: "table and column{name,type} are required" });
        }

        const connection = await dataSourceManager.connect(req.params.name);
        if (!connection) {
            return res.status(400).json({ error: "Data source not found or not available" });
        }

        try {
            const sqliteMgr = SQLiteManager.fromConnection(connection);
            const result = sqliteMgr.addColumn(table, column);
            const sql =
                `ALTER TABLE ${table} ADD COLUMN ${column.name} ${column.type}` +
                (column.notNull ? " NOT NULL" : "") +
                (column.default !== undefined ? ` DEFAULT ${column.default}` : "");
            res.json({ success: true, sql, result });
        } catch (err) {
            // Fallback to raw execute if available
            if (connection && typeof connection.execute === "function") {
                let sql = `ALTER TABLE ${table} ADD COLUMN ${column.name} ${column.type}`;
                if (column.notNull) sql += " NOT NULL";
                if (column.default !== undefined) sql += ` DEFAULT ${column.default}`;
                const result = await connection.execute(sql);
                return res.json({ success: true, sql, result, fallback: true });
            }
            throw err;
        }
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post("/api/datasources/:name/sqlite/drop-column", async (req, res) => {
    try {
        const { table, column } = req.body;
        if (!table || !column) {
            return res.status(400).json({ error: "table and column are required" });
        }

        const connection = await dataSourceManager.connect(req.params.name);
        if (!connection) {
            return res.status(400).json({ error: "Data source not found or not available" });
        }

        try {
            const sqliteMgr = SQLiteManager.fromConnection(connection);
            const result = sqliteMgr.dropColumn(table, column);
            return res.json({ success: true, result });
        } catch (err) {
            // Fallback: attempt native DROP COLUMN, otherwise return helpful guidance
            if (connection && typeof connection.execute === "function") {
                const trySql = `ALTER TABLE ${table} DROP COLUMN ${column}`;
                try {
                    const result = await connection.execute(trySql);
                    return res.json({ success: true, sql: trySql, result });
                } catch (err2) {
                    return res.status(400).json({
                        error: "DROP COLUMN not supported by this SQLite version via ALTER TABLE. The server attempted both programmatic rebuild and native DROP; manual rebuild may be required.",
                        hint: "Use /api/datasources/:name/query to inspect schema (PRAGMA table_info) and perform manual rebuild steps as needed.",
                        details: err2.message
                    });
                }
            }
            return res.status(400).json({
                error: "DROP COLUMN not supported by this SQLite connection. You must perform a table rebuild: create a new table with desired columns, copy data, drop old table, rename new table.",
                hint: "Use /api/datasources/:name/query to inspect schema (PRAGMA table_info) and perform manual rebuild steps as needed.",
                details: err.message
            });
        }
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// List all tables in a SQLite database
app.get("/api/datasources/:name/sqlite/tables", async (req, res) => {
    try {
        const connection = await dataSourceManager.connect(req.params.name);
        if (!connection) {
            return res.status(400).json({ error: "Data source not found or not available" });
        }

        const result = await connection.listTables();
        res.json(result);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Get table schema/structure
app.get("/api/datasources/:name/sqlite/tables/:tableName/schema", async (req, res) => {
    try {
        const connection = await dataSourceManager.connect(req.params.name);
        if (!connection) {
            return res.status(400).json({ error: "Data source not found or not available" });
        }

        const result = await connection.getTableSchema(req.params.tableName);
        res.json(result);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Get table data with optional pagination
app.get("/api/datasources/:name/sqlite/tables/:tableName/data", async (req, res) => {
    try {
        const { limit = 100, offset = 0 } = req.query;
        const connection = await dataSourceManager.connect(req.params.name);
        if (!connection) {
            return res.status(400).json({ error: "Data source not found or not available" });
        }

        const tableName = req.params.tableName;
        const sql = `SELECT * FROM ${tableName} LIMIT ? OFFSET ?`;
        const result = await connection.query(sql, [parseInt(limit), parseInt(offset)]);

        // Also get total count
        const countResult = await connection.getRowCount(tableName);

        res.json({
            ...result,
            totalCount: countResult,
            limit: parseInt(limit),
            offset: parseInt(offset)
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Insert row into table
app.post("/api/datasources/:name/sqlite/tables/:tableName/rows", async (req, res) => {
    try {
        const { data } = req.body;
        if (!data || typeof data !== "object") {
            return res.status(400).json({ error: "data object is required" });
        }

        const connection = await dataSourceManager.connect(req.params.name);
        if (!connection) {
            return res.status(400).json({ error: "Data source not found or not available" });
        }

        const tableName = req.params.tableName;
        const columns = Object.keys(data);
        const values = Object.values(data);
        const placeholders = columns.map(() => "?").join(", ");

        const sql = `INSERT INTO ${tableName} (${columns.join(", ")}) VALUES (${placeholders})`;
        const result = await connection.execute(sql, values);

        res.json(result);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Update row in table
app.put("/api/datasources/:name/sqlite/tables/:tableName/rows/:rowId", async (req, res) => {
    try {
        const { data, idColumn = "id" } = req.body;
        if (!data || typeof data !== "object") {
            return res.status(400).json({ error: "data object is required" });
        }

        const connection = await dataSourceManager.connect(req.params.name);
        if (!connection) {
            return res.status(400).json({ error: "Data source not found or not available" });
        }

        const tableName = req.params.tableName;
        const rowId = req.params.rowId;

        const updates = Object.entries(data)
            .map(([key]) => `${key} = ?`)
            .join(", ");
        const values = [...Object.values(data), rowId];

        const sql = `UPDATE ${tableName} SET ${updates} WHERE ${idColumn} = ?`;
        const result = await connection.execute(sql, values);

        res.json(result);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Delete row from table
app.delete("/api/datasources/:name/sqlite/tables/:tableName/rows/:rowId", async (req, res) => {
    try {
        const { idColumn = "id" } = req.query;

        const connection = await dataSourceManager.connect(req.params.name);
        if (!connection) {
            return res.status(400).json({ error: "Data source not found or not available" });
        }

        const tableName = req.params.tableName;
        const rowId = req.params.rowId;

        const sql = `DELETE FROM ${tableName} WHERE ${idColumn} = ?`;
        const result = await connection.execute(sql, [rowId]);

        res.json(result);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get("/api/datasources/:name/triggers", async (req, res) => {
    try {
        const ds = dataSourceManager.get(req.params.name);
        if (!ds) {
            return res.status(404).json({ error: "Data source not found" });
        }
        res.json({ triggers: ds.config.triggers || [] });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post("/api/datasources/:name/triggers", async (req, res) => {
    try {
        const { watchProperty, setProperty, setValue, setType, evaluateJs } = req.body;
        if (!watchProperty || !setProperty) {
            return res.status(400).json({ error: "watchProperty and setProperty are required" });
        }

        const ds = dataSourceManager.get(req.params.name);
        if (!ds) {
            return res.status(404).json({ error: "Data source not found" });
        }

        if (!ds.config.triggers) {
            ds.config.triggers = [];
        }

        ds.config.triggers.push({
            watchProperty,
            setProperty,
            setValue,
            setType: setType || "string",
            evaluateJs: evaluateJs || false
        });

        await dataSourceManager.saveConfig();
        res.json({ success: true, triggers: ds.config.triggers });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete("/api/datasources/:name/triggers/:index", async (req, res) => {
    try {
        const ds = dataSourceManager.get(req.params.name);
        if (!ds) {
            return res.status(404).json({ error: "Data source not found" });
        }

        const index = parseInt(req.params.index);
        if (ds.config.triggers && index >= 0 && index < ds.config.triggers.length) {
            ds.config.triggers.splice(index, 1);
            await dataSourceManager.saveConfig();
        }

        res.json({ success: true, triggers: ds.config.triggers || [] });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Enable/disable visual feedback overlay
let globalSimulator = null;
let globalTarget = null;
let globalRawWs = null;
const globalInspectSessions = {};
let globalChromePort = null; // Track the Chrome debugging port
let recordingSession = null; // Track active recording session
const recordedEvents = []; // Store recorded events
let globalCDP = null; // Global CDP instance

app.post("/api/visual-feedback", async (req, res) => {
    const { enable, options } = req.body;

    if (!globalSimulator) {
        return res.status(400).json({ error: "No simulator available. Launch Chrome first." });
    }

    try {
        if (enable) {
            await globalSimulator.enableVisualFeedback(options || {});
            res.json({ ok: true, enabled: true });
        } else {
            await globalSimulator.disableVisualFeedback();
            res.json({ ok: true, enabled: false });
        }
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Start recording events on the current target
app.post("/api/recording/start", async (req, res) => {
    if (!globalTarget) {
        return res.status(400).json({ error: "No target available. Run a workflow or launch Chrome first." });
    }

    if (recordingSession) {
        return res.status(400).json({ error: "Recording already in progress" });
    }

    try {
        recordedEvents.length = 0; // Clear previous events
        recordingSession = {
            startTime: Date.now(),
            newEvents: [],
            pendingInputs: new Map() // Track pending input events by selector
        };

        // Listen to monitor events in real-time with deduplication
        const monitorHandler = (event) => {
            console.log("[Recording] Captured event:", event.type, event.selector || event.url);

            // Deduplicate input events for the same selector
            if (event.type === "input") {
                const selector = event.selector;

                // Clear any existing timer for this selector
                if (recordingSession.pendingInputs.has(selector)) {
                    clearTimeout(recordingSession.pendingInputs.get(selector).timer);
                }

                // Set a new timer to capture the final value after 1 second of no changes
                const timer = setTimeout(() => {
                    const pendingEvent = recordingSession.pendingInputs.get(selector);
                    if (pendingEvent) {
                        recordingSession.newEvents.push(pendingEvent.event);
                        recordingSession.pendingInputs.delete(selector);
                        console.log("[Recording] Finalized input for", selector, ":", pendingEvent.event.value);
                    }
                }, 1000); // Wait 1 second after last input

                // Store the latest event and timer
                recordingSession.pendingInputs.set(selector, {
                    event: event,
                    timer: timer
                });
            } else {
                // Non-input events are added immediately
                recordingSession.newEvents.push(event);
            }
        };

        recordingSession.monitorHandler = monitorHandler;
        globalTarget.on("monitor.event", monitorHandler);

        // Use Target's built-in recording functionality
        await globalTarget.startRecording();

        res.json({ ok: true, recording: true });
    } catch (err) {
        recordingSession = null;
        res.status(500).json({ error: err.message });
    }
});

// Stop recording and return captured events
app.post("/api/recording/stop", async (req, res) => {
    if (!recordingSession) {
        return res.status(400).json({ error: "No recording in progress" });
    }

    try {
        // Remove event listener
        if (recordingSession.monitorHandler) {
            globalTarget.off("monitor.event", recordingSession.monitorHandler);
        }

        // Flush any pending input events immediately
        if (recordingSession.pendingInputs) {
            for (const [selector, pending] of recordingSession.pendingInputs.entries()) {
                clearTimeout(pending.timer);
                recordingSession.newEvents.push(pending.event);
                console.log("[Recording] Flushed pending input for", selector);
            }
            recordingSession.pendingInputs.clear();
        }

        // Use Target's built-in recording functionality
        const actions = await globalTarget.stopRecording();

        recordingSession = null;

        res.json({
            ok: true
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Get recording status
app.get("/api/recording/status", (req, res) => {
    res.json({
        recording: !!recordingSession,
        targetAvailable: !!globalTarget,
        eventCount: recordedEvents.length
    });
});

// Get new events since last poll (for streaming)
app.get("/api/recording/events", (req, res) => {
    if (!recordingSession) {
        return res.status(400).json({ error: "No recording session active" });
    }

    const events = recordingSession.newEvents.splice(0); // Get all and clear
    res.json({ events });
});

// Run a workflow JSON posted in request body or reference a saved workflow
app.post("/api/run", async (req, res) => {
    let workflow = req.body.workflow;
    try {
        if (!workflow && req.body.workflowFile) {
            const f = path.join(workflowsDir, req.body.workflowFile);
            workflow = JSON.parse(fs.readFileSync(f, "utf8"));
        }
    } catch (err) {
        return res.status(400).json({ error: "invalid workflow file" });
    }

    if (!workflow || !Array.isArray(workflow.steps)) {
        return res.status(400).json({ error: "missing steps" });
    }

    try {
        // Import CDP
        const cdpPath = path.join(__dirname, "..", "src", "cdp", "main.js");
        const cdpMod = await import(pathToFileURL(cdpPath).href);
        const CDP = cdpMod.default;

        // Launch Chrome with CDP
        const browserWidth = req.body.browserWidth || 1280;
        const browserHeight = req.body.browserHeight || 720;

        globalCDP = await CDP.launch({
            port: 9222 + Math.floor(Math.random() * 1000),
            urls: [],
            chromeArgs: [`--window-size=${browserWidth},${browserHeight}`, `--window-position=0,0`]
        });

        globalChromePort = globalCDP.port;
        console.log(`[Workflow] Chrome launched on port ${globalCDP.port}`);

        // Wait a moment for initial targets to be created
        await new Promise((r) => setTimeout(r, 500));

        // Get the page target (Chrome creates a new tab automatically)
        const targets = Array.from(globalCDP.targets.list.values());
        const pageTarget = targets.find((t) => t.type === "page");

        if (!pageTarget) {
            throw new Error("No page target found");
        }

        // Connect to target
        await pageTarget.connect();
        globalTarget = pageTarget;

        // Get simulator from target
        const simulator = await pageTarget.getSimulator();
        globalSimulator = simulator;

        console.log(`[Workflow] Ready - Target: ${pageTarget.id}`);

        // Prepare context for actions
        const context = {
            cdp: globalCDP,
            target: pageTarget,
            simulator,
            data: {},
            dataSourceManager: dataSourceManager, // Add data source manager to context
            helpers: {
                waitForElement: (...args) => simulator.waitForElement(...args),
                clickElement: (...args) => simulator.clickElement(...args),
                fillInput: (...args) => simulator.fillInput(...args),
                navigate: (url) => pageTarget.navigate(url)
            }
        };

        // Enable visual feedback if requested - do this early and wait for it to initialize
        console.log("[Workflow] Visual feedback requested:", req.body.visualFeedback);
        if (req.body.visualFeedback) {
            console.log("[Workflow] Enabling visual feedback with options:", req.body.visualFeedbackOptions);
            try {
                await simulator.enableVisualFeedback(req.body.visualFeedbackOptions || {});
                // Give the overlay time to fully initialize and render
                await new Promise((r) => setTimeout(r, 1000));
                console.log("[Workflow] Visual feedback enabled and ready");

                // Test: Add a visible red box to confirm overlay is working
                await simulator.target.eval(`
                    (function() {
                        const testBox = document.createElement('div');
                        testBox.style.cssText = 'position: fixed; top: 20px; left: 20px; width: 200px; height: 100px; background: red; color: white; z-index: 9999999; padding: 10px; font-size: 16px; font-weight: bold; border: 3px solid yellow;';
                        testBox.textContent = 'OVERLAY TEST - If you see this, overlay is working!';
                        document.body.appendChild(testBox);
                        console.log('[Test] Red box added to page');
                    })()
                `);

                // Test: Show cursor at center of screen as visual confirmation
                await simulator.visualOverlay.moveCursor(640, 360);
                console.log("[Workflow] Test cursor moved to center");
            } catch (err) {
                console.error("[Workflow] Failed to enable visual feedback:", err);
            }
        } else {
            console.log("[Workflow] Visual feedback disabled");
        }

        // Set headers for Server-Sent Events
        res.setHeader("Content-Type", "text/event-stream");
        res.setHeader("Cache-Control", "no-cache");
        res.setHeader("Connection", "keep-alive");
        res.flushHeaders();

        // Helper to send step result
        const sendResult = (index, result) => {
            res.write(`data: ${JSON.stringify({ index, result })}\n\n`);
        };

        // Execute workflow steps
        for (let stepIndex = 0; stepIndex < workflow.steps.length; stepIndex++) {
            const step = workflow.steps[stepIndex];

            // Add delay between steps for more human-like execution (except first step)
            if (stepIndex > 0) {
                await new Promise((r) => setTimeout(r, 500));
            }

            const actionDef = actionsRegistry.get(step.action);
            if (!actionDef) {
                sendResult(stepIndex, { action: step.action, ok: false, error: "action not found" });
                break;
            }

            const ActionClass = actionDef.klass;
            try {
                // Resolve data source references in params before executing
                const resolvedParams = await resolveDataSourceReferences(step.params || {}, context);

                const inst = new ActionClass(resolvedParams);
                let actionResult;

                if (typeof inst.execute === "function") {
                    actionResult = await inst.execute(context);
                } else if (typeof inst.run === "function") {
                    actionResult = await inst.run(context);
                }

                // Determine success/failure from action result
                let isSuccess = true;
                let errorMessage = null;

                if (actionResult) {
                    // If result has explicit success field, use it
                    if (actionResult.success === false) {
                        isSuccess = false;
                        errorMessage = actionResult.error || "Action failed";
                    } else if (actionResult.error) {
                        // If there's an error field, consider it a failure
                        isSuccess = false;
                        errorMessage = actionResult.error;
                    }
                }

                // Check validate if it exists
                if (typeof inst.validate === "function") {
                    const validateOk = await inst.validate(context);
                    if (!validateOk) {
                        isSuccess = false;
                        errorMessage = errorMessage || "Validation failed";
                    }
                }

                // Send result immediately
                if (!isSuccess) {
                    sendResult(stepIndex, {
                        action: step.action,
                        ok: false,
                        error: errorMessage,
                        detail: actionResult
                    });
                    break;
                } else {
                    sendResult(stepIndex, {
                        action: step.action,
                        ok: true,
                        detail: actionResult
                    });
                }
            } catch (err) {
                sendResult(stepIndex, { action: step.action, ok: false, error: err.message });
                break;
            }
        }

        // Send completion signal
        res.write('data: {"complete": true}\n\n');
        res.end();
    } catch (err) {
        console.error("[Workflow] Error:", err);
        res.status(500).json({ error: err.message });
    }
});

/**
 * Resolve data source references in workflow parameters
 * Supports syntax:
 * - {{dataSourceName.field}} or {{dataSourceName.table.column}} - Query from data source
 * - {{key}} - Get from context.data (set by set-data action)
 */
async function resolveDataSourceReferences(params, context) {
    const resolved = {};

    for (const [key, value] of Object.entries(params)) {
        if (typeof value === "string") {
            // Check if value contains data source references
            const matches = value.matchAll(/\{\{([^}]+)\}\}/g);
            let resolvedValue = value;

            for (const match of matches) {
                const reference = match[1].trim();
                const parts = reference.split(".");

                // First check if it's a simple key in context.data
                if (parts.length === 1 && context.data && context.data[reference] !== undefined) {
                    const extractedValue = context.data[reference];
                    resolvedValue = resolvedValue.replace(match[0], String(extractedValue));
                    console.log(`[Workflow] Resolved {{${reference}}} from context.data: ${extractedValue}`);
                    continue;
                }

                // Otherwise, try to resolve from data source
                if (parts.length >= 2) {
                    const dataSourceName = parts[0];
                    const path = parts.slice(1);

                    try {
                        // Get data from context.data if already loaded, otherwise query
                        let data;
                        if (context.data && context.data[dataSourceName]) {
                            data = context.data[dataSourceName];
                        } else {
                            // Query the data source
                            const manager = context.dataSourceManager;
                            if (manager) {
                                let query;
                                if (path.length === 2) {
                                    // SQLite: table.column format
                                    query = `SELECT ${path[1]} FROM ${path[0]} LIMIT 1`;
                                } else if (path.length === 1) {
                                    // JSON: field format
                                    query = path[0];
                                }

                                if (query) {
                                    const result = await manager.query(dataSourceName, query);
                                    if (result.success && result.rows.length > 0) {
                                        data = result.rows[0];
                                    }
                                }
                            }
                        }

                        // Extract the value from data using path
                        let extractedValue = data;
                        for (const pathPart of path) {
                            if (extractedValue && typeof extractedValue === "object") {
                                extractedValue = extractedValue[pathPart];
                            }
                        }

                        // Replace the reference with the actual value
                        if (extractedValue !== undefined) {
                            resolvedValue = resolvedValue.replace(match[0], String(extractedValue));
                            console.log(`[Workflow] Resolved {{${reference}}} from data source: ${extractedValue}`);
                        }
                    } catch (err) {
                        console.error(`[Workflow] Failed to resolve reference ${reference}:`, err);
                        // Leave the reference as-is if resolution fails
                    }
                }
            }

            resolved[key] = resolvedValue;
        } else if (typeof value === "object" && value !== null) {
            // Recursively resolve nested objects
            resolved[key] = await resolveDataSourceReferences(value, context);
        } else {
            resolved[key] = value;
        }
    }

    return resolved;
}

// --- CDP-driven inspector endpoints ---
// Start an inspector session: injects handlers into all available execution contexts
app.post("/api/inspect/start", async (req, res) => {
    try {
        if (!globalTarget)
            return res
                .status(400)
                .json({ ok: false, error: "No target available (run a workflow or launch Chrome first)" });

        const sessionId = `s-${Date.now()}-${Math.floor(Math.random() * 9999)}`;
        const q = [];
        const session = { id: sessionId, queue: q, contexts: [], handlers: [] };
        globalInspectSessions[sessionId] = session;

        // Ensure Runtime domain events are enabled using Target's enable() method
        try {
            await globalTarget.enable("Runtime");
        } catch (e) {}

        // collect existing contexts by listening for executionContextCreated for a short window
        const foundContexts = [];
        const ctxCollector = (params) => {
            try {
                if (params && params.context) {
                    foundContexts.push(params.context);
                }
            } catch (e) {}
        };
        globalTarget.on("Runtime.executionContextCreated", ctxCollector);

        // wait briefly to collect contexts
        await new Promise((r) => setTimeout(r, 300));
        // stop collecting
        try {
            globalTarget.off("Runtime.executionContextCreated", ctxCollector);
        } catch (e) {}

        // If none found, try to request page.getFrameTree and still proceed with top-level context
        if (!foundContexts.length) {
            // attempt to create a synthetic main context entry
            foundContexts.push({ id: null, auxData: { isDefault: true }, name: "main" });
        }

        // If the client requested 'overlay' mode, use CDP Overlay.setInspectMode
        if (req.body && req.body.mode === "overlay") {
            try {
                await globalTarget.enable("Overlay");
                await globalTarget.enable("DOM");
            } catch (e) {}

            const overlayHandler = async (params) => {
                try {
                    if (params && params.backendNodeId) {
                        const backendNodeId = params.backendNodeId;

                        // Get DOM node info using Target's send() method
                        const describeResp = await globalTarget.send("DOM.describeNode", { backendNodeId });
                        if (!describeResp || !describeResp.node) return;

                        const node = describeResp.node;

                        // Generate selector using CDP DOM methods only
                        let selector = null;

                        // Try getting node with nodeId first
                        let nodeId = node.nodeId;

                        // Build selector path from node attributes
                        const tagName = node.nodeName ? node.nodeName.toLowerCase() : "";
                        const nodeAttrs = node.attributes || [];

                        // Parse attributes array [name, value, name, value, ...]
                        const attrs = {};
                        for (let i = 0; i < nodeAttrs.length; i += 2) {
                            if (nodeAttrs[i] && nodeAttrs[i + 1] !== undefined) {
                                attrs[nodeAttrs[i]] = nodeAttrs[i + 1];
                            }
                        }

                        // Build path selector from parent to node for more stability
                        // Multi-element selectors are more resilient to attribute changes
                        try {
                            const path = [];
                            let currentNodeId = nodeId;

                            // Traverse up to 5 levels
                            for (let level = 0; level < 5; level++) {
                                const nodeResp = await globalRawWs.send("DOM.describeNode", {
                                    nodeId: currentNodeId
                                });
                                if (!nodeResp || !nodeResp.node) break;

                                const n = nodeResp.node;
                                const tag = n.nodeName ? n.nodeName.toLowerCase() : "";
                                if (tag === "html" || tag === "#document") break;

                                const nAttrs = n.attributes || [];
                                const nAttrMap = {};
                                for (let i = 0; i < nAttrs.length; i += 2) {
                                    if (nAttrs[i] && nAttrs[i + 1] !== undefined) {
                                        nAttrMap[nAttrs[i]] = nAttrs[i + 1];
                                    }
                                }

                                let seg = tag;

                                // Prefer stable attributes (id, data attributes, role) over dynamic ones
                                if (nAttrMap.id) {
                                    seg = `#${nAttrMap.id}`;
                                    path.unshift(seg);
                                    break; // ID is unique, stop here
                                } else if (nAttrMap["data-testid"] || nAttrMap["data-test"] || nAttrMap["data-id"]) {
                                    // Prefer test IDs as they're meant to be stable
                                    const testAttr =
                                        nAttrMap["data-testid"] || nAttrMap["data-test"] || nAttrMap["data-id"];
                                    const attrName = nAttrMap["data-testid"]
                                        ? "data-testid"
                                        : nAttrMap["data-test"]
                                          ? "data-test"
                                          : "data-id";
                                    seg += `[${attrName}="${testAttr}"]`;
                                } else if (nAttrMap.role && level === 0) {
                                    // Include role for the target element only
                                    seg += `[role="${nAttrMap.role}"]`;
                                } else if (nAttrMap.class && level === 0) {
                                    // Only use class for the target element, not parents
                                    const cls = nAttrMap.class.trim().split(/\s+/).filter(Boolean);
                                    // Filter out likely dynamic classes (those with numbers, random strings)
                                    const stableClasses = cls.filter((c) => !/\d{3,}|[a-f0-9]{8,}/i.test(c));
                                    if (stableClasses.length) {
                                        seg += `.${stableClasses[0]}`;
                                    }
                                }

                                path.unshift(seg);

                                if (!n.parentNode || !n.parentNode.nodeId) break;
                                currentNodeId = n.parentNode.nodeId;
                            }

                            selector = path.length > 1 ? path.join(" > ") : path[0] || tagName;
                        } catch (e) {
                            // Fallback: try ID, then class, then just tag
                            if (attrs.id) {
                                selector = `#${attrs.id}`;
                            } else if (attrs.class) {
                                const classes = attrs.class.trim().split(/\s+/).filter(Boolean);
                                if (classes.length) {
                                    selector = `${tagName}.${classes.slice(0, 2).join(".")}`;
                                }
                            } else {
                                selector = tagName;
                            }
                        }

                        // Disable inspect mode
                        try {
                            await globalTarget.send("Overlay.setInspectMode", { mode: "none" });
                        } catch (e) {}

                        if (selector) {
                            session.queue.push({ session: sessionId, selector });
                        }
                    }
                } catch (e) {
                    console.error("Overlay handler error:", e);
                }
            };

            globalTarget.on("Overlay.inspectNodeRequested", overlayHandler);
            session.handlers.push(overlayHandler);

            // Enable inspect mode with searchForNode
            try {
                await globalTarget.send("Overlay.setInspectMode", {
                    mode: "searchForNode",
                    highlightConfig: {
                        showInfo: true,
                        showStyles: false,
                        contentColor: { r: 255, g: 235, b: 59, a: 0.28 },
                        paddingColor: { r: 147, g: 196, b: 125, a: 0.28 },
                        borderColor: { r: 255, g: 193, b: 7, a: 0.9 },
                        marginColor: { r: 246, g: 178, b: 107, a: 0.28 }
                    }
                });
            } catch (e) {
                console.error("Failed to enable inspect mode:", e);
            }

            res.json({ ok: true, sessionId, mode: "overlay" });
            return;
        }

        // If the client requested 'breakpoint' mode, install a DOMDebugger event listener breakpoint
        // and listen for Debugger.paused events to compute a selector without injecting scripts.
        if (req.body && req.body.mode === "breakpoint") {
            try {
                await globalTarget.send("Debugger.enable", {});
            } catch (e) {}
            try {
                await globalTarget.send("DOMDebugger.setEventListenerBreakpoint", { eventName: "click" });
            } catch (e) {}

            const pausedHandler = async (method, params) => {
                try {
                    if (method !== "Debugger.paused" || !params || !params.callFrames) return;
                    const top = params.callFrames[0];
                    if (!top || !top.callFrameId) return;
                    const expr = `(function(){ try{ var e = (typeof arguments !== 'undefined' && arguments[0]) ? arguments[0] : (typeof event !== 'undefined'? event : null); var el = e && (e.target || e.srcElement) ? (e.target || e.srcElement) : null; if(!el) return null; function seg(e){ var tag=e.tagName.toLowerCase(); var cls=(e.className||'').toString().trim().split(/\\s+/).filter(Boolean); var s=tag; if(cls.length) s+='.'+cls.slice(0,2).map(c=> (CSS&&CSS.escape)?CSS.escape(c):c ).join('.'); try{ var same=(e.parentNode?Array.from(e.parentNode.querySelectorAll(s)):[]); if(same.length===1) return s; }catch(e){} try{ var children=e.parentNode?Array.from(e.parentNode.children):[]; var idx=1; for(var i=0;i<children.length;i++){ if(children[i].tagName && children[i].tagName.toLowerCase()===tag){ if(children[i]===e){ idx = children.slice(0,i+1).filter(c=>c.tagName&&c.tagName.toLowerCase()===tag).length; break; } } } s += ':nth-of-type('+idx+')'; }catch(e){} return s; } var parts=[]; var node=el; while(node && node.nodeType===1 && node.tagName.toLowerCase()!=="html"){ parts.unshift(seg(node)); node=node.parentNode; } for(var start=parts.length-1; start>=0; start--){ var cand = parts.slice(start).join(' > '); try{ var found=document.querySelectorAll(cand); if(found && found.length===1) return cand;}catch(e){} } return parts.join(' > '); }catch(ex){return null;} })()`;

                    const evalResp = await globalTarget.send("Debugger.evaluateOnCallFrame", {
                        callFrameId: top.callFrameId,
                        expression: expr,
                        returnByValue: true
                    });
                    let sel = null;
                    try {
                        sel =
                            evalResp &&
                            evalResp.result &&
                            (evalResp.result.result && evalResp.result.result.value
                                ? evalResp.result.result.value
                                : evalResp.result.value);
                    } catch (e) {
                        sel = null;
                    }
                    if (!sel && evalResp && evalResp.result && evalResp.result.value) sel = evalResp.result.value;
                    if (sel) session.queue.push({ session: sessionId, selector: sel });
                    try {
                        await globalTarget.send("Debugger.resume", {});
                    } catch (e) {}
                } catch (e) {}
            };

            globalTarget.on("Debugger.paused", pausedHandler);
            session.handlers.push(pausedHandler);
            res.json({ ok: true, sessionId });
            return;
        }

        // Build inspector script to inject into each context
        const serverUrl = `http://127.0.0.1:${process.env.PORT || 3001}`;
        const prefix = "__CDP_INSPECT__:";
        const inspectorScript = `(function(){ if(window.__cdp_inspector_active) return; window.__cdp_inspector_active=true; window.__cdp_inspector_handlers = window.__cdp_inspector_handlers || {}; function generateUniqueSelector(el){ if(!el) return null; try{ if(el.id) { return '#'+(CSS && CSS.escape?CSS.escape(el.id):el.id); } }catch(e){} function seg(e){ var tag=e.tagName.toLowerCase(); var cls=(e.className||'').toString().trim().split(/\s+/).filter(Boolean); var s=tag; if(cls.length) s+='.'+cls.slice(0,2).map(c=> (CSS&&CSS.escape)?CSS.escape(c):c ).join('.'); try{ var same=(e.parentNode?Array.from(e.parentNode.querySelectorAll(s)):[]); if(same.length===1) return s; }catch(e){} try{ var children=e.parentNode?Array.from(e.parentNode.children):[]; var idx=1; for(var i=0;i<children.length;i++){ if(children[i].tagName && children[i].tagName.toLowerCase()===tag){ if(children[i]===e){ idx = children.slice(0,i+1).filter(c=>c.tagName&&c.tagName.toLowerCase()===tag).length; break; } } } s += ':nth-of-type('+idx+')'; }catch(e){} return s; } var parts=[]; var node=el; while(node && node.nodeType===1 && node.tagName.toLowerCase()!=='html'){ parts.unshift(seg(node)); node=node.parentNode; } for(var start=parts.length-1; start>=0; start--){ var cand = parts.slice(start).join(' > '); try{ var found=document.querySelectorAll(cand); if(found && found.length===1) return cand;}catch(e){} } return parts.join(' > '); }
        function clickHandler(e){ try{ e.preventDefault(); e.stopPropagation(); var sel = generateUniqueSelector(e.target); try{ console.log('${prefix}'+JSON.stringify({session:'${sessionId}', selector: sel, tag: e.target.tagName})); }catch(ex){} if(!window.__cdp_inspector_keep) { removeHandlers(); } }catch(err){} }
        function mouseOverHandler(e){ try{ var t=e.target; var r=t.getBoundingClientRect(); var hl=window.__cdp_inspector_highlight; if(!hl){ hl=document.createElement('div'); hl.style.position='absolute'; hl.style.pointerEvents='none'; hl.style.background='rgba(255,235,59,0.28)'; hl.style.border='2px solid rgba(255,193,7,0.9)'; hl.style.zIndex=2147483647; hl.id='__cdp_inspector_highlight'; document.body.appendChild(hl); window.__cdp_inspector_highlight=hl; } var left=r.left + (window.pageXOffset||0); var top=r.top + (window.pageYOffset||0); hl.style.left = left+'px'; hl.style.top = top+'px'; hl.style.width = r.width+'px'; hl.style.height = r.height+'px'; }catch(e){} }
        function mouseOutHandler(e){ try{ var hl=window.__cdp_inspector_highlight; if(hl && hl.parentNode) hl.parentNode.removeChild(hl); window.__cdp_inspector_highlight=null; }catch(e){} }
        function addHandlers(){ document.addEventListener('mouseover', mouseOverHandler, true); document.addEventListener('mouseout', mouseOutHandler, true); document.addEventListener('click', clickHandler, true); window.__cdp_inspector_handlers = { mouseOverHandler, mouseOutHandler, clickHandler }; }
        function removeHandlers(){ try{ var h = window.__cdp_inspector_handlers; if(h){ document.removeEventListener('mouseover', h.mouseOverHandler, true); document.removeEventListener('mouseout', h.mouseOutHandler, true); document.removeEventListener('click', h.clickHandler, true); } var hl=window.__cdp_inspector_highlight; if(hl && hl.parentNode) hl.parentNode.removeChild(hl); window.__cdp_inspector_active=false; window.__cdp_inspector_handlers=null; window.__cdp_inspector_highlight=null; }catch(e){} }
        addHandlers(); })()`;

        // Attach inspector into each found context (context.id may be null - treat as top-level)
        for (const c of foundContexts) {
            try {
                const ctxId = c && c.id ? c.id : undefined;
                // use Runtime.evaluate with contextId when available
                if (ctxId !== undefined) {
                    await globalTarget.send("Runtime.evaluate", { expression: inspectorScript, contextId: ctxId });
                    session.contexts.push(ctxId);
                } else {
                    await globalTarget.send("Runtime.evaluate", { expression: inspectorScript });
                    session.contexts.push(null);
                }
            } catch (e) {
                // ignore per-context failures
            }
        }

        // add an event handler for console logs for this session
        const consoleHandler = (method, params) => {
            try {
                if (
                    method === "Runtime.consoleAPICalled" &&
                    params &&
                    Array.isArray(params.args) &&
                    params.args.length
                ) {
                    const a0 = params.args[0];
                    const v = a0 && (a0.value || a0.description);
                    if (!v || typeof v !== "string") return;
                    if (!v.startsWith(prefix)) return;
                    const payload = v.slice(prefix.length);
                    try {
                        const obj = JSON.parse(payload);
                        if (obj && obj.session === sessionId) {
                            session.queue.push(obj);
                        }
                    } catch (e) {}
                }
            } catch (e) {}
        };
        globalTarget.on("Runtime.consoleAPICalled", consoleHandler);
        session.handlers.push(consoleHandler);

        res.json({ ok: true, sessionId });
    } catch (err) {
        res.status(500).json({ ok: false, error: String(err) });
    }
});

// Poll for events collected for a session
app.get("/api/inspect/poll", (req, res) => {
    const { sessionId } = req.query || {};
    if (!sessionId || !globalInspectSessions[sessionId])
        return res.status(404).json({ ok: false, error: "session not found" });
    const s = globalInspectSessions[sessionId];
    const items = s.queue.splice(0, s.queue.length);
    res.json({ ok: true, events: items });
});

// Stop an inspector session and remove handlers
app.post("/api/inspect/stop", async (req, res) => {
    const { sessionId } = req.body || {};
    if (!sessionId || !globalInspectSessions[sessionId])
        return res.status(404).json({ ok: false, error: "session not found" });
    const s = globalInspectSessions[sessionId];
    // remove console handlers
    try {
        if (globalTarget) {
            for (const h of s.handlers) {
                try {
                    globalTarget.off("*", h);
                } catch (e) {}
            }
        }

        // If this was an overlay mode session, disable Overlay inspect mode
        try {
            await globalTarget.send("Overlay.setInspectMode", { mode: "none" });
            await globalTarget.send("Overlay.disable", {});
        } catch (e) {}

        // If this was a breakpoint mode session, disable debugger
        try {
            await globalTarget.send("DOMDebugger.removeEventListenerBreakpoint", { eventName: "click" });
            await globalTarget.send("Debugger.disable", {});
        } catch (e) {}

        // evaluate removal script in attached contexts (for script injection mode)
        const removal = `(function(){ try{ if(window.__cdp_inspector_handlers){ var h=window.__cdp_inspector_handlers; document.removeEventListener('mouseover', h.mouseOverHandler, true); document.removeEventListener('mouseout', h.mouseOutHandler, true); document.removeEventListener('click', h.clickHandler, true); } if(window.__cdp_inspector_highlight && window.__cdp_inspector_highlight.parentNode) window.__cdp_inspector_highlight.parentNode.removeChild(window.__cdp_inspector_highlight); window.__cdp_inspector_active=false; window.__cdp_inspector_handlers=null; window.__cdp_inspector_highlight=null; }catch(e){} })()`;
        for (const ctxId of s.contexts) {
            try {
                if (ctxId !== null && ctxId !== undefined)
                    await globalTarget.send("Runtime.evaluate", { expression: removal, contextId: ctxId });
                else await globalTarget.send("Runtime.evaluate", { expression: removal });
            } catch (e) {}
        }
    } catch (e) {}
    delete globalInspectSessions[sessionId];
    res.json({ ok: true });
});

// Debug: list active inspect sessions and their context info
app.get("/api/debug/inspect-sessions", (req, res) => {
    try {
        const out = {};
        for (const id of Object.keys(globalInspectSessions)) {
            const s = globalInspectSessions[id];
            out[id] = {
                contexts: s.contexts || [],
                queueLength: (s.queue && s.queue.length) || 0,
                handlers: (s.handlers && s.handlers.length) || 0
            };
        }
        res.json({ ok: true, sessions: out });
    } catch (e) {
        res.status(500).json({ ok: false, error: String(e) });
    }
});

// Allow CLI override: `node server.js 3002`
const port = process.argv[2] || process.env.PORT || 3001;
if (!fs.existsSync(workflowsDir)) fs.mkdirSync(workflowsDir, { recursive: true });

app.listen(port, () => {
    console.log(
        `cdp-automation server running at http://localhost:${port} (argv:${process.argv[2] || "none"}, env.PORT:${
            process.env.PORT || "none"
        })`
    );
});
