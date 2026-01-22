/**
 * SQLite Data Source - Handles SQLite database connections and queries
 */

import Database from "better-sqlite3";
import path from "path";
import fs from "fs";

class SQLiteSource {
    constructor(config) {
        this.config = config;
        this.db = null;
    }

    /**
     * Connect to SQLite database
     */
    async connect() {
        try {
            let dbPath = this.config.path;

            // Handle relative paths
            if (!path.isAbsolute(dbPath)) {
                dbPath = path.resolve(process.cwd(), dbPath);
            }

            // Check if we should create a new database
            const createNew = this.config.createNew === true;

            // If creating new, ensure directory exists
            if (createNew) {
                const dbDir = path.dirname(dbPath);
                if (!fs.existsSync(dbDir)) {
                    fs.mkdirSync(dbDir, { recursive: true });
                }
            } else {
                // For linking to existing, check if file exists
                if (!fs.existsSync(dbPath)) {
                    throw new Error(
                        `Database file not found: ${dbPath}. Use createNew option to create a new database.`
                    );
                }
            }

            // Open database
            this.db = new Database(dbPath, {
                readonly: this.config.readonly || false,
                fileMustExist: false, // Allow creation
                timeout: this.config.timeout || 5000,
                verbose: this.config.verbose ? console.log : undefined
            });

            console.log(`[SQLiteSource] ${createNew ? "Created new" : "Connected to"} database: ${dbPath}`);
            return this.db;
        } catch (err) {
            console.error("[SQLiteSource] Connection error:", err);
            throw err;
        }
    }

    /**
     * Disconnect from database
     */
    disconnect() {
        if (this.db) {
            this.db.close();
            this.db = null;
            console.log("[SQLiteSource] Disconnected from database");
        }
    }

    /**
     * Execute a SELECT query
     */
    async query(sql, params = []) {
        if (!this.db) {
            throw new Error("Not connected to database");
        }

        try {
            const stmt = this.db.prepare(sql);
            const rows = stmt.all(...params);

            console.log(`[SQLiteSource] Query executed: ${sql.substring(0, 100)}... (${rows.length} rows)`);

            return {
                success: true,
                rows: rows,
                count: rows.length
            };
        } catch (err) {
            console.error("[SQLiteSource] Query error:", err);
            return {
                success: false,
                error: err.message,
                rows: [],
                count: 0
            };
        }
    }

    /**
     * Execute an INSERT/UPDATE/DELETE query
     */
    async execute(sql, params = []) {
        if (!this.db) {
            throw new Error("Not connected to database");
        }

        try {
            const stmt = this.db.prepare(sql);
            const info = stmt.run(...params);

            console.log(`[SQLiteSource] Execute: ${sql.substring(0, 100)}... (${info.changes} changes)`);

            return {
                success: true,
                changes: info.changes,
                lastInsertRowid: info.lastInsertRowid
            };
        } catch (err) {
            console.error("[SQLiteSource] Execute error:", err);
            return {
                success: false,
                error: err.message,
                changes: 0
            };
        }
    }

    /**
     * Get table schema
     */
    async getTableSchema(tableName) {
        const sql = `PRAGMA table_info(${tableName})`;
        return await this.query(sql);
    }

    /**
     * List all tables
     */
    async listTables() {
        const sql = "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name";
        return await this.query(sql);
    }

    /**
     * Get row count for a table
     */
    async getRowCount(tableName) {
        const sql = `SELECT COUNT(*) as count FROM ${tableName}`;
        const result = await this.query(sql);
        return result.rows[0]?.count || 0;
    }

    /**
     * Test connection
     */
    async test() {
        try {
            const result = await this.query("SELECT 1 as test");
            return result.success && result.rows[0]?.test === 1;
        } catch (err) {
            return false;
        }
    }
}

export default SQLiteSource;
