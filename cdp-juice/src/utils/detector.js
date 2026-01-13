// chromeWindowDetector.mjs
import fs from "fs";
import path from "path";
import os from "os";
import Database from "better-sqlite3";
import Emitter from "events";

/**
 * Attempts to fetch CDP targets from an active debugging endpoint.
 * @param {string} host
 * @param {number} port
 * @returns Promise<Array<target>>
 */
export async function findCDPTargets({ host = "127.0.0.1", port = 9222 } = {}) {
    try {
        const res = await fetch(`http://${host}:${port}/json/list`);
        if (!res.ok) return [];
        const list = await res.json();
        return list.map((t) => ({
            id: t.id || t.webSocketDebuggerUrl || t.url,
            title: t.title || "(untitled)",
            url: t.url || "",
            type: t.type || "page",
            webSocketDebuggerUrl: t.webSocketDebuggerUrl
        }));
    } catch (err) {
        // no debugger running or cannot connect
        return [];
    }
}

/**
 * Locate likely Chrome user-data directories for the current OS.
 * Returns absolute paths of candidate profile base directories (User Data).
 */
export function findChromeUserDataDirs() {
    const home = os.homedir();
    const candidates = [];

    if (process.platform === "win32") {
        const local = process.env.LOCALAPPDATA || path.join(home, "AppData", "Local");
        candidates.push(path.join(local, "Google", "Chrome", "User Data"));
        candidates.push(path.join(local, "Chromium", "User Data"));
    } else if (process.platform === "darwin") {
        candidates.push(path.join(home, "Library", "Application Support", "Google", "Chrome"));
        candidates.push(path.join(home, "Library", "Application Support", "Chromium"));
    } else {
        // linux
        candidates.push(path.join(home, ".config", "google-chrome"));
        candidates.push(path.join(home, ".config", "chromium"));
        candidates.push(path.join(home, ".config", "google-chrome-beta"));
    }

    return candidates.filter((p) => fs.existsSync(p));
}

/**
 * For a given profile (User Data) folder, return found profile subfolders
 * (Default, Profile 1, Profile 2, ...) that contain a History DB.
 * @param {string} userDataDir
 */
export function listProfiles(userDataDir) {
    if (!fs.existsSync(userDataDir)) return [];
    const entries = fs.readdirSync(userDataDir, { withFileTypes: true });
    return entries
        .filter((e) => e.isDirectory())
        .map((d) => path.join(userDataDir, d.name))
        .filter((profileDir) => fs.existsSync(path.join(profileDir, "History")));
}

/**
 * Read recent URLs (most recent N) from a History SQLite file.
 * Uses better-sqlite3 (synchronous) for simplicity.
 * @param {string} historyPath
 * @param {number} limit
 * @returns Array<{url,title,last_visit_time}>
 */
export function readRecentFromHistory(historyPath, limit = 30) {
    try {
        // copy DB to temp path to avoid locking issues if Chrome is running
        const tmp = path.join(os.tmpdir(), `history_copy_${Date.now()}.db`);
        fs.copyFileSync(historyPath, tmp);
        const db = new Database(tmp, { readonly: true });
        const rows = db
            .prepare(`SELECT url, title, last_visit_time FROM urls ORDER BY last_visit_time DESC LIMIT ?`)
            .all(limit);
        db.close();
        try {
            fs.unlinkSync(tmp);
        } catch (e) {}
        return rows.map((r) => ({
            url: r.url,
            title: r.title || r.url,
            last_visit_time: r.last_visit_time
        }));
    } catch (err) {
        // can't read DB (locked, permission, or schema differences)
        return [];
    }
}

/**
 * Read cookies from Chrome's Cookies database
 * @param {string} cookiesPath - Path to Cookies database file
 * @param {string} host - Optional: filter by host (e.g., ".google.com")
 * @returns Array of cookie objects
 */
export function readCookiesFromProfile(cookiesPath, host = null) {
    try {
        const tmp = path.join(os.tmpdir(), `cookies_copy_${Date.now()}.db`);
        fs.copyFileSync(cookiesPath, tmp);
        const db = new Database(tmp, { readonly: true });

        let query = `SELECT host_key, name, value, path, expires_utc, is_secure, is_httponly, samesite 
                     FROM cookies`;

        if (host) {
            query += ` WHERE host_key LIKE ?`;
        }

        const rows = host ? db.prepare(query).all(`%${host}%`) : db.prepare(query).all();

        db.close();
        try {
            fs.unlinkSync(tmp);
        } catch (e) {}

        return rows.map((r) => ({
            name: r.name,
            value: r.value,
            domain: r.host_key,
            path: r.path,
            expires: r.expires_utc,
            secure: r.is_secure === 1,
            httpOnly: r.is_httponly === 1,
            sameSite: r.samesite === 0 ? "None" : r.samesite === 1 ? "Lax" : "Strict"
        }));
    } catch (err) {
        console.error("Error reading cookies:", err);
        return [];
    }
}

/**
 * Aggregate discovery:
 * - Try CDP targets first
 * - Then scan profiles and show recent pages per profile
 *
 * Returns an object:
 * { cdpTargets: [...], profiles: [ { profilePath, recentUrls: [...] } ] }
 */
export async function discoverBrowserState({ cdpHost = "127.0.0.1", cdpPort = 9222, recentLimit = 30 } = {}) {
    const userDirs = findChromeUserDataDirs();
    const profiles = [];

    for (const dir of userDirs) {
        const profs = listProfiles(dir);

        for (const p of profs) {
            const hist = path.join(p, "History");
            if (!fs.existsSync(hist)) continue;

            const recent = readRecentFromHistory(hist, recentLimit);
            const info = readProfileInfo(p);

            profiles.push({
                userDataDir: dir,
                profilePath: p,
                profileDirName: path.basename(p), // Default / Profile 1
                profileName: info.profileName || path.basename(p),
                email: info.email,
                avatarIndex: info.avatarIndex,
                recent
            });
        }
    }

    return profiles;
}

function readProfileInfo(profileDir) {
    try {
        const prefPath = path.join(profileDir, "Preferences");
        if (!fs.existsSync(prefPath)) return {};

        const raw = fs.readFileSync(prefPath, "utf8");
        const json = JSON.parse(raw);

        return {
            profileName: json?.profile?.name || null,
            email: json?.account_info?.[0]?.email || null,
            avatarIndex: json?.profile?.avatar_index ?? null
        };
    } catch {
        return {};
    }
}

/**
 * Profile watcher that monitors Chrome profile History databases for changes using file system watching
 */
export class ProfileWatcher extends Emitter {
    constructor() {
        super();
        this.watchers = [];
        this.debounceTimers = new Map();
        this.debounceDelay = 500; // Wait 500ms after change before emitting
    }

    async start() {
        if (this.watchers.length > 0) {
            console.log("Profile watcher already running");
            return;
        }

        console.log("Starting profile file system watcher");
        const userDirs = findChromeUserDataDirs();
        const allProfiles = [];

        for (const dir of userDirs) {
            const profiles = listProfiles(dir);

            for (const profilePath of profiles) {
                const historyPath = path.join(profilePath, "History");
                const historyWalPath = path.join(profilePath, "History-wal"); // WAL file for SQLite

                // Read initial profile data
                const recent = readRecentFromHistory(historyPath, 30);
                const info = readProfileInfo(profilePath);

                allProfiles.push({
                    userDataDir: dir,
                    profilePath,
                    profileDirName: path.basename(profilePath),
                    profileName: info.profileName || path.basename(profilePath),
                    email: info.email,
                    avatarIndex: info.avatarIndex,
                    recent
                });

                // Watch the main History file
                try {
                    const watcher = fs.watch(historyPath, (eventType, filename) => {
                        this.#handleFileChange(profilePath, historyPath, eventType);
                    });
                    this.watchers.push({ watcher, path: historyPath });
                    console.log(`Watching: ${historyPath}`);
                } catch (error) {
                    console.error(`Failed to watch ${historyPath}:`, error.message);
                }

                // Also watch the WAL file if it exists (Chrome uses WAL mode)
                if (fs.existsSync(historyWalPath)) {
                    try {
                        const walWatcher = fs.watch(historyWalPath, (eventType, filename) => {
                            this.#handleFileChange(profilePath, historyWalPath, eventType);
                        });
                        this.watchers.push({ watcher: walWatcher, path: historyWalPath });
                        console.log(`Watching: ${historyWalPath}`);
                    } catch (error) {
                        console.error(`Failed to watch ${historyWalPath}:`, error.message);
                    }
                }
            }
        }

        console.log(`Watching ${this.watchers.length} database files`);
        return allProfiles;
    }

    #handleFileChange(profilePath, filePath, eventType) {
        // Debounce: SQLite writes can trigger multiple events
        const key = profilePath;

        if (this.debounceTimers.has(key)) {
            clearTimeout(this.debounceTimers.get(key));
        }

        this.debounceTimers.set(
            key,
            setTimeout(async () => {
                try {
                    console.log(`History database changed: ${profilePath}`);

                    // Read the updated history
                    const historyPath = path.join(profilePath, "History");
                    const recent = readRecentFromHistory(historyPath, 30);
                    const info = readProfileInfo(profilePath);

                    const profile = {
                        profilePath,
                        profileDirName: path.basename(profilePath),
                        profileName: info.profileName || path.basename(profilePath),
                        email: info.email,
                        avatarIndex: info.avatarIndex,
                        recent
                    };

                    this.emit("changed", profile);
                } catch (error) {
                    console.error(`Error reading profile after change:`, error);
                }

                this.debounceTimers.delete(key);
            }, this.debounceDelay)
        );
    }

    stop() {
        console.log("Stopping profile file system watcher");

        // Clear all debounce timers
        for (const timer of this.debounceTimers.values()) {
            clearTimeout(timer);
        }
        this.debounceTimers.clear();

        // Close all watchers
        for (const { watcher, path } of this.watchers) {
            try {
                watcher.close();
                console.log(`Stopped watching: ${path}`);
            } catch (error) {
                console.error(`Error closing watcher for ${path}:`, error);
            }
        }

        this.watchers = [];
        console.log("Profile watcher stopped");
    }
}
