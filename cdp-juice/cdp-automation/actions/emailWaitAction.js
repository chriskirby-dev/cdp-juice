/**
 * EmailWaitAction - Base class for waiting for emails via IMAP
 * Monitors inbox for new emails matching criteria and processes them
 */
import BaseAction from "./baseAction.js";

class EmailWaitAction extends BaseAction {
    static id = "email-wait";
    static title = "Wait for Email";
    static describe(data) {
        if (!data) return "Wait for email";
        const to = data.email ? `at ${data.email}` : "";
        const subj = data.subjectRegex ? ` subject contains "${data.subjectRegex}"` : "";
        const from = data.fromRegex ? ` from contains "${data.fromRegex}"` : "";
        return `Wait for email ${to}${from}${subj}`.trim();
    }
    static model = [
        { name: "imapHost", type: "text", label: "IMAP Host", required: true, default: "imap.gmail.com" },
        { name: "imapPort", type: "number", label: "IMAP Port", default: 993 },
        { name: "email", type: "text", label: "Email Address", required: true, default: "digicatchall@gmail.com" },
        {
            name: "password",
            type: "password",
            label: "Password/App Password",
            required: true,
            default: "rulstuxmpykahkfv"
        },
        { name: "emailAgeLimit", type: "number", label: "Max Email Age (minutes)", default: 2 },
        { name: "subjectRegex", type: "text", label: "Subject Regex Filter" },
        { name: "fromRegex", type: "text", label: "From Address Regex Filter" },
        { name: "bodyRegex", type: "text", label: "Body Content Regex Filter" },
        { name: "bodyExtractRegex", type: "text", label: "Body Extract Pattern (with capture group)" },
        { name: "phoneExtractRegex", type: "text", label: "Phone Extract Regex (optional, used as fallback)" },
        { name: "storeExtracted", type: "text", label: "Store extracted value as (data key)" },
        { name: "saveToDataSource", type: "select", label: "Save to Data Source (name)" },
        { name: "dataSourceField", type: "text", label: "Data Source Field/Column" },
        { name: "timeout", type: "number", label: "Timeout (seconds)", default: 300 },
        { name: "markAsRead", type: "boolean", label: "Mark as read after processing", default: true },
        { name: "storeBody", type: "text", label: "Store body as (data key)" }
    ];

    // (descriptive static.describe defined above)

    constructor(params) {
        super(params);
        this.Imap = null;
    }

    /**
     * Initialize IMAP module (dynamic import)
     */
    async loadImap() {
        if (this.Imap) return this.Imap;

        try {
            // Dynamic import for imap module (CommonJS module)
            const imapModule = await import("imap");
            this.Imap = imapModule.default || imapModule;
            return this.Imap;
        } catch (e) {
            throw new Error("IMAP module not installed. Run: npm install imap");
        }
    }

    /**
     * Connect to IMAP server and return connection
     */
    async connectImap() {
        const Imap = await this.loadImap();
        const { imapHost, imapPort = 993, email, password } = this.params;

        return new Promise((resolve, reject) => {
            const imap = new Imap({
                user: email,
                password: password,
                host: imapHost,
                port: imapPort,
                tls: true,
                tlsOptions: { rejectUnauthorized: false }
            });

            imap.once("ready", () => {
                console.log("[Email Wait] IMAP connection ready");
                resolve(imap);
            });

            imap.once("error", (err) => {
                console.error("[Email Wait] IMAP error:", err);
                reject(err);
            });

            imap.connect();
        });
    }

    /**
     * Parse email content from IMAP fetch results
     */
    parseEmail(msg, seqno) {
        return new Promise((resolve, reject) => {
            const email = {
                seqno,
                subject: "",
                from: "",
                body: "",
                html: "",
                date: null
            };

            msg.on("body", (stream, info) => {
                let buffer = "";
                stream.on("data", (chunk) => {
                    buffer += chunk.toString("utf8");
                });
                stream.once("end", () => {
                    // Parse headers and body
                    if (info.which === "HEADER") {
                        const lines = buffer.split("\r\n");
                        lines.forEach((line) => {
                            if (line.toLowerCase().startsWith("subject:")) {
                                email.subject = line.substring(8).trim();
                            } else if (line.toLowerCase().startsWith("from:")) {
                                email.from = line.substring(5).trim();
                            } else if (line.toLowerCase().startsWith("date:")) {
                                email.date = new Date(line.substring(5).trim());
                            }
                        });
                    } else if (info.which === "TEXT") {
                        // Store body content - prefer plain text over HTML
                        if (buffer.includes("<html") || buffer.includes("<body")) {
                            // This is HTML content - skip it, we'll use plain text if available
                            email.html = buffer;
                        } else {
                            // This is plain text content - use it
                            email.body = buffer
                                .replace(/=\r?\n/g, "") // Remove soft line breaks from quoted-printable
                                .replace(/=([0-9A-F]{2})/g, (match, hex) => String.fromCharCode(parseInt(hex, 16))) // Decode quoted-printable
                                .trim();

                            console.log(
                                `[Email Wait] Extracted plain text body (${
                                    email.body.length
                                } chars): ${email.body.substring(0, 200)}...`
                            );
                        }
                    }
                });
            });

            msg.once("end", () => {
                // If we only got HTML and no plain text, fall back to extracting text from HTML
                if (!email.body && email.html) {
                    console.log("[Email Wait] Only HTML available, extracting text...");
                    email.body = email.html
                        .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, " ")
                        .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, " ")
                        .replace(/<[^>]*>/g, " ")
                        .replace(/&nbsp;/g, " ")
                        .replace(/&amp;/g, "&")
                        .replace(/&lt;/g, "<")
                        .replace(/&gt;/g, ">")
                        .replace(/&quot;/g, '"')
                        .replace(/\s+/g, " ")
                        .trim();
                }
                resolve(email);
            });
        });
    }

    /**
     * Check if email matches filters
     */
    matchesFilters(email) {
        const { subjectRegex, fromRegex, bodyRegex } = this.params;

        if (subjectRegex) {
            const regex = new RegExp(subjectRegex, "i");
            if (!regex.test(email.subject)) {
                console.log(`[Email Wait] Subject doesn't match: ${email.subject}`);
                return false;
            }
        }

        if (fromRegex) {
            const regex = new RegExp(fromRegex, "i");
            if (!regex.test(email.from)) {
                console.log(`[Email Wait] From doesn't match: ${email.from}`);
                return false;
            }
        }

        if (bodyRegex) {
            const regex = new RegExp(bodyRegex, "i");
            if (!regex.test(email.body)) {
                console.log(`[Email Wait] Body doesn't match filter`);
                return false;
            }
        }

        return true;
    }

    /**
     * Process email after it's been received
     * Override this in subclasses for custom processing
     */
    async processEmail(email, context) {
        console.log(`[Email Wait] Processing email: ${email.subject}`);

        let extractedValue = null;

        // Helper: normalize phone-like values by removing leading US country code (1 or +1)
        const normalizePhone = (val) => {
            if (!val || typeof val !== "string") return val;
            // Keep only digits
            const digits = val.replace(/[^\d]/g, "");
            if (digits.length === 11 && digits.startsWith("1")) return digits.slice(1);
            return digits.length >= 10 ? digits : val.replace(/[^+\d]/g, "");
        };

        // Extract value from body using regex if pattern provided
        if (this.params.bodyExtractRegex && context.data) {
            try {
                // Allow patterns provided as "/pattern/flags" or plain strings like "phone number is (\\d{10,11})"
                let pat = this.params.bodyExtractRegex;
                let flags = "i"; // default to case-insensitive

                const slashForm = pat.match(/^\/(.*)\/([gimsuy]*)$/);
                if (slashForm) {
                    pat = slashForm[1];
                    flags = slashForm[2] || flags;
                }

                // Avoid global flag when using capture groups (we want the first match and captures)
                flags = flags.replace(/g/g, "");

                let regex;
                try {
                    regex = new RegExp(pat, flags);
                } catch (e) {
                    console.warn(
                        `[Email Wait] Invalid bodyExtractRegex; pattern: ${this.params.bodyExtractRegex}`,
                        e && e.message
                    );
                }

                if (regex) {
                    console.log(`[Email Wait] Using bodyExtractRegex: /${pat}/${flags}`);
                    const match = regex.exec(email.body);
                    if (match) {
                        // Use first capture group if available, otherwise use full match
                        extractedValue = match[1] || match[0];
                        // If extracted value looks like a phone, normalize and strip leading country code
                        const maybeNormalized = normalizePhone(extractedValue);
                        if (maybeNormalized && typeof maybeNormalized === "string" && /\d{10}/.test(maybeNormalized)) {
                            extractedValue = maybeNormalized;
                        }
                        console.log(`[Email Wait] Extracted value: ${extractedValue}`);

                        // Store in temporary context.data if key provided
                        if (this.params.storeExtracted) {
                            context.data[this.params.storeExtracted] = extractedValue;
                        }
                    } else {
                        console.warn(`[Email Wait] Extraction regex didn't match body content`);
                    }
                }
            } catch (err) {
                console.error(`[Email Wait] Error extracting from body:`, err);
            }
        }

        // Fallback: if no extracted value but caller expects a stored value, try common phone-number patterns
        if (extractedValue === null && context.data && this.params.storeExtracted) {
            try {
                // If user provided a custom phone extract regex, try it first
                if (this.params.phoneExtractRegex) {
                    try {
                        const userRe = new RegExp(this.params.phoneExtractRegex, "g");
                        const um = userRe.exec(email.body);
                        if (um) {
                            const raw = um[0];
                            const normalized = raw.replace(/[^+\d]/g, "");
                            const norm = normalizePhone(normalized);
                            extractedValue = norm;
                            console.log(`[Email Wait] Fallback (user) extracted phone: ${extractedValue}`);
                            context.data[this.params.storeExtracted] = extractedValue;
                        }
                    } catch (e) {
                        console.warn(`[Email Wait] Invalid phoneExtractRegex provided, skipping:`, e && e.message);
                    }
                }

                // If still not found, try common US phone formats and long digit strings (10-15 digits)
                if (extractedValue === null) {
                    const phoneRegexes = [
                        /(?:\+?1[-.\s]?)?\(?([2-9]\d{2})\)?[-.\s]?([2-9]\d{2})[-.\s]?(\d{4})/g,
                        /(\d{10,15})/g
                    ];

                    for (const r of phoneRegexes) {
                        r.lastIndex = 0;
                        const m = r.exec(email.body);
                        if (m) {
                            // Normalize to digits only (keep leading + if present)
                            const raw = m[0];
                            const normalized = raw.replace(/[^+\d]/g, "");
                            const norm = normalizePhone(normalized);
                            extractedValue = norm;
                            console.log(`[Email Wait] Fallback extracted phone: ${extractedValue}`);
                            context.data[this.params.storeExtracted] = extractedValue;
                            break;
                        }
                    }
                }
            } catch (err) {
                console.error(`[Email Wait] Error during fallback phone extraction:`, err);
            }
        }

        // Save to data source if specified
        if (this.params.saveToDataSource && this.params.dataSourceField && extractedValue !== null) {
            try {
                const manager = context.dataSourceManager;
                if (manager) {
                    const dataSourceName = this.params.saveToDataSource;
                    const field = this.params.dataSourceField;

                    // If the value looks like a phone number, log explicitly
                    try {
                        const digitsOnly = (extractedValue || "").replace(/[^\d+]/g, "");
                        const digitCount = (digitsOnly.replace(/\D/g, "") || "").length;
                        if (digitCount >= 10 && digitCount <= 15) {
                            console.log(
                                `[Email Wait] Saving phone number ${extractedValue} to data source ${dataSourceName} field ${field}`
                            );
                        } else {
                            console.log(
                                `[Email Wait] Saving value to data source ${dataSourceName} and field ${field}`
                            );
                        }
                    } catch (e) {
                        console.log(`[Email Wait] Saving value to data source ${dataSourceName} and field ${field}`);
                    }

                    // Store the value - assuming the data source is JSON-based
                    // You may need to adjust this based on your data source type
                    await manager.set(dataSourceName, field, extractedValue);
                    console.log(
                        `[Email Wait] Saved value to data source ${dataSourceName}.${field}: ${extractedValue}`
                    );
                } else {
                    console.warn(`[Email Wait] Data source manager not available`);
                }
            } catch (err) {
                console.error(`[Email Wait] Error saving to data source:`, err);
            }
        }

        // Fallback: if no explicit data source configured but we detected a phone-like value,
        // save it into the common "assurance-wireless" dataset under the `phone` property.
        if (
            extractedValue !== null &&
            context.dataSourceManager &&
            !(this.params.saveToDataSource && this.params.dataSourceField)
        ) {
            try {
                const manager = context.dataSourceManager;
                const dsName = "assurance-wireless";
                const dsField = "phone";
                // Heuristic: only apply for phone-like values (10+ digits)
                const digitsOnly = (String(extractedValue) || "").replace(/[^\d]/g, "");
                if (digitsOnly.length >= 10) {
                    try {
                        console.log(
                            `[Email Wait] Fallback saving phone number ${extractedValue} to data source ${dsName} field ${dsField}`
                        );
                        await manager.set(dsName, dsField, extractedValue);
                        console.log(`[Email Wait] Fallback saved ${dsName}.${dsField}: ${extractedValue}`);
                    } catch (e) {
                        console.warn(`[Email Wait] Fallback save failed for ${dsName}.${dsField}:`, e && e.message);
                    }
                }
            } catch (e) {
                console.error(`[Email Wait] Error during fallback save to assurance-wireless:`, e && e.message);
            }
        }

        // Store body in data object if requested
        if (this.params.storeBody && context.data) {
            context.data[this.params.storeBody] = email.body;
        }

        return { success: true, email };
    }

    /**
     * Wait for matching email to arrive
     */
    async waitForEmail(context) {
        const { timeout = 300, markAsRead = true } = this.params;
        // Fallback polling interval (seconds) used only if server notifications don't arrive.
        const pollIntervalSec =
            this.params.pollInterval !== undefined && this.params.pollInterval !== null
                ? Number(this.params.pollInterval)
                : 5;
        const startTime = Date.now();
        const timeoutMs = timeout * 1000;

        // Determine minimum acceptable email date based on emailAgeLimit (minutes).
        // Default: 2 minutes before action started (only accept emails that arrived after this threshold).
        const ageLimitMinutes =
            this.params.emailAgeLimit !== undefined && this.params.emailAgeLimit !== null
                ? Number(this.params.emailAgeLimit)
                : 2;
        const minAcceptMs = startTime - ageLimitMinutes * 60 * 1000;
        const minAcceptDate = new Date(minAcceptMs);
        console.log(
            `[Email Wait] Enforcing email age limit: only emails after ${minAcceptDate.toISOString()} will be considered`
        );

        let imap = null;

        try {
            imap = await this.connectImap();

            return await new Promise((resolve, reject) => {
                // Helper: wait for IMAP 'mail' event or timeout (fallback to polling)
                const waitForMailEvent = () => {
                    return new Promise((res) => {
                        try {
                            let done = false;

                            const cleanup = () => {
                                try {
                                    imap.removeListener("mail", onMail);
                                } catch (e) {}
                                try {
                                    imap.removeListener("exists", onExists);
                                } catch (e) {}
                                try {
                                    imap.removeListener("update", onUpdate);
                                } catch (e) {}
                                clearTimeout(to);
                            };

                            const onMail = () => {
                                if (done) return;
                                done = true;
                                cleanup();
                                res(true);
                            };

                            const onExists = () => {
                                if (done) return;
                                done = true;
                                cleanup();
                                res(true);
                            };

                            const onUpdate = () => {
                                if (done) return;
                                done = true;
                                cleanup();
                                res(true);
                            };

                            const to = setTimeout(() => {
                                if (done) return;
                                done = true;
                                cleanup();
                                res(false);
                            }, pollIntervalSec * 1000);

                            imap.once("mail", onMail);
                            imap.once("exists", onExists);
                            imap.once("update", onUpdate);
                        } catch (e) {
                            // If anything goes wrong, fallback to timeout
                            setTimeout(() => res(false), pollIntervalSec * 1000);
                        }
                    });
                };

                const processedKeys = new Set();

                const checkEmails = async () => {
                    if (Date.now() - startTime > timeoutMs) {
                        if (imap) imap.end();
                        return reject(new Error("Timeout waiting for email"));
                    }

                    try {
                        await new Promise((resOpen, rejOpen) => {
                            imap.openBox("INBOX", false, (err, box) => {
                                if (err) return rejOpen(err);
                                resOpen(box);
                            });
                        });

                        // Search for unseen emails ONLY
                        const uids = await new Promise((resSearch, rejSearch) => {
                            imap.search(["UNSEEN"], (err, results) => {
                                if (err) return rejSearch(err);
                                resSearch(results || []);
                            });
                        });

                        if (uids.length === 0) {
                            console.log("[Email Wait] No UNSEEN emails found, waiting for server notification...");
                            // Wait for the IMAP server to notify of new mail (IDLE), fallback to polling on timeout
                            try {
                                await waitForMailEvent();
                            } catch (e) {}
                            setImmediate(checkEmails);
                            return;
                        }

                        console.log(`[Email Wait] Found ${uids.length} UNSEEN email(s) with UIDs: ${uids.join(", ")}`);

                        // Fetch and check emails
                        const fetch = imap.fetch(uids, {
                            bodies: ["HEADER", "TEXT"],
                            struct: true,
                            markSeen: false
                        });

                        const emails = [];
                        const emailPromises = [];

                        fetch.on("message", (msg, seqno) => {
                            const promise = this.parseEmail(msg, seqno);
                            emailPromises.push(promise);
                            promise.then((email) => {
                                emails.push(email);
                            });
                        });

                        fetch.once("error", async (err) => {
                            console.error("[Email Wait] Fetch error:", err);
                            try {
                                await waitForMailEvent();
                            } catch (e) {}
                            setImmediate(checkEmails);
                        });

                        fetch.once("end", async () => {
                            // Wait for all emails to be fully parsed
                            await Promise.all(emailPromises);

                            console.log(`[Email Wait] Checking ${emails.length} parsed emails...`);

                            // Sort emails newest-first so we stop once we hit an older-than-threshold message
                            const getEmailMs = (e) => {
                                try {
                                    if (!e || !e.date) return 0;
                                    return e.date && e.date.getTime ? e.date.getTime() : new Date(e.date).getTime();
                                } catch (ex) {
                                    return 0;
                                }
                            };

                            emails.sort((a, b) => getEmailMs(b) - getEmailMs(a));

                            // Check if any email matches filters (newest-first). If we encounter an email older than the
                            // configured age limit, stop scanning older messages and wait for new mail to arrive.
                            for (let i = 0; i < emails.length; i++) {
                                const email = emails[i];
                                console.log(`[Email Wait] Email ${i + 1}/${emails.length}:`);
                                console.log(`  Subject: ${email.subject}`);
                                console.log(`  From: ${email.from}`);
                                console.log(`  Body preview: ${email.body.substring(0, 100)}...`);

                                // Enforce email age limit: if no date, treat as old and skip; if we hit an email older
                                // than the threshold, stop scanning further (older) emails and wait for new mail.
                                const emailMs = getEmailMs(email);
                                if (!emailMs) {
                                    console.log("  Skipping email: no date available");
                                    continue;
                                }
                                if (Number.isFinite(emailMs) && emailMs < minAcceptMs) {
                                    console.log(
                                        `  Stopping scan: encountered email at ${new Date(emailMs).toISOString()} which is older than age limit`
                                    );
                                    // Close box/leave connection open and wait for notification
                                    try {
                                        await waitForMailEvent();
                                    } catch (e) {}
                                    setImmediate(checkEmails);
                                    return;
                                }

                                const matches = this.matchesFilters(email);
                                console.log(`  Matches filters: ${matches}`);
                                if (matches) {
                                    // Build a dedupe key (prefer date+subject, fallback to seqno)
                                    const key = `${email.date && email.date.toISOString ? email.date.toISOString() : ""}||${email.subject}||${email.seqno}`;
                                    if (processedKeys.has(key)) {
                                        console.log(
                                            `[Email Wait] Skipping duplicate email (already processed): ${key}`
                                        );
                                        continue;
                                    }

                                    console.log(`[Email Wait] ✓ Email ${i + 1} matches filters!`);

                                    // Process email (can be overridden by subclasses)
                                    console.log(`[Email Wait] Processing matched email...`);
                                    const result = await this.processEmail(email, context);

                                    // Mark as read after successful processing if requested
                                    if (markAsRead) {
                                        try {
                                            imap.addFlags([email.seqno], ["\\Seen"], (err) => {
                                                if (err) console.error("[Email Wait] Error marking as read:", err);
                                            });
                                        } catch (e) {
                                            console.error("[Email Wait] Error setting Seen flag:", e && e.message);
                                        }
                                    }

                                    // Record processed key to avoid duplicates during this run
                                    processedKeys.add(key);

                                    imap.end();
                                    return resolve(result);
                                }
                            }

                            // No matching email found, wait for server notification before checking again
                            console.log("[Email Wait] No matching emails, waiting for server notification...");
                            try {
                                await waitForMailEvent();
                            } catch (e) {}
                            setImmediate(checkEmails);
                        });
                    } catch (err) {
                        console.error("[Email Wait] Error checking emails:", err);
                        try {
                            await waitForMailEvent();
                        } catch (e) {}
                        setImmediate(checkEmails);
                    }
                };

                // Start checking
                checkEmails();
            });
        } catch (error) {
            if (imap) {
                try {
                    imap.end();
                } catch (e) {}
            }
            throw error;
        }
    }

    async run(context) {
        const { email, imapHost } = this.params;

        console.log(`[Action email-wait] Waiting for email at ${email} on ${imapHost}`);

        try {
            const result = await this.waitForEmail(context);

            return {
                success: true,
                ...result,
                timestamp: new Date().toISOString()
            };
        } catch (error) {
            console.error(`[Action email-wait] Error:`, error);
            return {
                success: false,
                error: error.message || "Failed to wait for email"
            };
        }
    }
}

export default EmailWaitAction;
