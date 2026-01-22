import Database from "better-sqlite3";

class SQLiteManager {
    constructor(db) {
        // `db` can be a better-sqlite3 Database instance or a file path string
        if (typeof db === "string") {
            this.db = new Database(db);
            this._ownsDb = true;
        } else {
            this.db = db;
            this._ownsDb = false;
        }
    }

    static fromConnection(conn) {
        // Accept either a sqliteSource instance (with .db) or a better-sqlite3 Database
        if (!conn) throw new Error("No connection provided");
        if (conn.db) return new SQLiteManager(conn.db);
        if (conn.config && conn.config.path) return new SQLiteManager(conn.config.path);
        // last resort: if conn itself is a Database instance
        return new SQLiteManager(conn);
    }

    close() {
        if (this._ownsDb && this.db) {
            try {
                this.db.close();
            } catch (e) {}
            this.db = null;
        }
    }

    getTableInfo(table) {
        const stmt = this.db.prepare(`PRAGMA table_info(${table})`);
        return stmt.all();
    }

    getCreateSql(table) {
        const row = this.db.prepare(`SELECT sql FROM sqlite_master WHERE type='table' AND name = ?`).get(table);
        return row ? row.sql : null;
    }

    createTable(table, columns = [], options = {}) {
        if (!table || !columns.length) throw new Error("table and columns are required");
        const defs = columns.map((c) => {
            let def = `${c.name} ${c.type}`;
            if (c.notNull) def += " NOT NULL";
            if (c.default !== undefined) def += ` DEFAULT ${c.default}`;
            if (c.primary) def += " PRIMARY KEY";
            return def;
        });
        const sql = `CREATE TABLE ${options.ifNotExists ? "IF NOT EXISTS " : ""}${table} (${defs.join(", ")})`;
        return this.db.prepare(sql).run();
    }

    addColumn(table, column) {
        if (!table || !column || !column.name || !column.type) throw new Error("table and column{name,type} required");
        let sql = `ALTER TABLE ${table} ADD COLUMN ${column.name} ${column.type}`;
        if (column.notNull) sql += " NOT NULL";
        if (column.default !== undefined) sql += ` DEFAULT ${column.default}`;
        return this.db.prepare(sql).run();
    }

    // Drop column by rebuilding the table without the column (best-effort)
    dropColumn(table, columnName) {
        if (!table || !columnName) throw new Error("table and column required");

        const info = this.getTableInfo(table);
        if (!info || info.length === 0) throw new Error(`Table not found: ${table}`);

        const remaining = info.filter((c) => c.name !== columnName);
        if (remaining.length === info.length) throw new Error(`Column not found: ${columnName}`);

        const tmpName = `${table}__new__${Date.now()}`;

        // Build CREATE TABLE for new table using PRAGMA info
        const colsDef = remaining
            .map((c) => {
                let def = `${c.name} ${c.type}`;
                if (c.notnull) def += " NOT NULL";
                if (c.dflt_value !== null && c.dflt_value !== undefined) def += ` DEFAULT ${c.dflt_value}`;
                if (c.pk) def += " PRIMARY KEY";
                return def;
            })
            .join(", ");

        const createSql = `CREATE TABLE ${tmpName} (${colsDef})`;

        // Get list of indexes to recreate later
        const indexes = this.db
            .prepare(`SELECT name, sql FROM sqlite_master WHERE type='index' AND tbl_name = ?`)
            .all(table);

        const colNames = remaining.map((c) => c.name);

        const copySql = `INSERT INTO ${tmpName} (${colNames.join(",")}) SELECT ${colNames.join(",")} FROM ${table}`;

        // Transactional rebuild
        const trans = this.db.transaction(() => {
            this.db.prepare(createSql).run();
            this.db.prepare(copySql).run();
            this.db.prepare(`DROP TABLE ${table}`).run();
            this.db.prepare(`ALTER TABLE ${tmpName} RENAME TO ${table}`).run();

            // Recreate indexes
            for (const idx of indexes) {
                if (idx.sql) {
                    // Attempt to recreate index SQL (it references the old table name, but rename already applied)
                    try {
                        this.db.prepare(idx.sql).run();
                    } catch (e) {
                        // noop - best-effort
                    }
                }
            }
        });

        try {
            trans();
            return { success: true };
        } catch (err) {
            throw err;
        }
    }
}

export default SQLiteManager;
