import { spawn } from "child_process";
import path from "path";
import os from "os";
import fs from "fs";

/**
 * Try to find a Chrome/Chromium executable on the system.
 * You can pass override `chromePath`.
 */
export function findChromeBinary(chromePath) {
    if (chromePath && fs.existsSync(chromePath)) return chromePath;

    const plat = process.platform;
    const candidates = [];

    if (plat === "win32") {
        const programFiles = process.env.PROGRAMFILES || "C:\\Program Files";
        const pfx86 = process.env["PROGRAMFILES(X86)"] || "C:\\Program Files (x86)";
        candidates.push(path.join(programFiles, "Google", "Chrome", "Application", "chrome.exe"));
        candidates.push(path.join(pfx86, "Google", "Chrome", "Application", "chrome.exe"));
        candidates.push(path.join(programFiles, "Chromium", "Application", "chrome.exe"));
    } else if (plat === "darwin") {
        candidates.push("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome");
        candidates.push("/Applications/Chromium.app/Contents/MacOS/Chromium");
        candidates.push(path.join(os.homedir(), "Applications", "Google Chrome.app/Contents/MacOS/Google Chrome"));
    } else {
        // linux
        candidates.push("/usr/bin/google-chrome");
        candidates.push("/usr/bin/google-chrome-stable");
        candidates.push("/usr/bin/chromium");
        candidates.push("/snap/bin/chromium");
    }

    for (const p of candidates) {
        if (fs.existsSync(p)) return p;
    }
    return null;
}

/**
 * Launch Chrome with remote debugging port and given URLs.
 * @param {Array<string>} urls
 * @param {Object} options
 *  - chromePath (optional)
 *  - port (default 9222)
 *  - userDataDir (optional) - if present, Chrome will use that profile folder (or we create a temporary one)
 *  - newWindow (boolean) - whether to open in a new window (default true)
 */

export function launchChromeWithDebug(urls = [], { chromePath, port = 9222, userDataDir, newWindow = true } = {}) {
    const bin = findChromeBinary(chromePath);
    if (!bin) throw new Error("Chrome binary not found.");

    // ALWAYS guarantee a user data dir
    let profileDir = userDataDir;
    if (!profileDir) {
        profileDir = fs.mkdtempSync(path.join(os.tmpdir(), "cdp-profile-"));
    }

    // Create Default profile directory if it doesn't exist
    const defaultDir = path.join(profileDir, "Default");
    if (!fs.existsSync(defaultDir)) {
        fs.mkdirSync(defaultDir, { recursive: true });
    }

    // Create Preferences file to disable password manager
    const prefsPath = path.join(defaultDir, "Preferences");
    const prefs = {
        credentials_enable_service: false,
        profile: {
            password_manager_enabled: false
        }
    };
    fs.writeFileSync(prefsPath, JSON.stringify(prefs, null, 2));
    console.log("[launcher] Created Preferences file to disable password manager");

    const args = [
        `--user-data-dir=${profileDir}`,
        `--remote-debugging-port=${port}`,
        "--no-first-run",
        "--disable-default-apps",
        "--disable-popup-blocking",
        "--disable-infobars",
        "--disable-notifications"
    ];

    if (newWindow) args.push("--new-window");
    for (const u of urls) args.push(u);

    console.log("[launcher] chrome:", bin);
    console.log("[launcher] args:", args.join(" "));

    const child = spawn(bin, args, {
        detached: true,
        stdio: "ignore"
    });

    child.unref();

    return {
        pid: child.pid,
        port,
        userDataDir: profileDir,
        binary: bin,
        args
    };
}
// ...existing code from Launcher.js...
