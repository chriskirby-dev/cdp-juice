import fs from "fs";
import path from "path";

const logFilePath = path.join(process.cwd(), "debug.log");

function log(message) {
    const timestamp = new Date().toISOString();
    const logMessage = `[${timestamp}] ${message}\n`;

    try {
        // Write to file
        fs.appendFileSync(logFilePath, logMessage);
    } catch (err) {
        // Silently fail if we can't write to file
    }

    // Also write to console
    console.log(message);
}

export default log;
