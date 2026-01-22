/**
 * SmsVerificationAction - Wait for SMS forwarded to email and extract authorization code
 * Extends EmailWaitAction to specifically handle SMS verification codes
 */
import EmailWaitAction from "./emailWaitAction.js";

class SmsVerificationAction extends EmailWaitAction {
    static id = "sms-verification";
    static title = "SMS Verification (via Email)";
    static model = [
        { name: "imapHost", type: "text", label: "IMAP Host", required: true, default: "imap.gmail.com" },
        { name: "imapPort", type: "number", label: "IMAP Port", default: 993 },
        { name: "email", type: "text", label: "Email Address", required: true },
        { name: "password", type: "password", label: "Password/App Password", required: true },
        {
            name: "smsFromRegex",
            type: "text",
            label: "SMS From Filter",
            default: ".*",
            description: "Filter emails by sender (e.g., SMS gateway)"
        },
        {
            name: "codePattern",
            type: "text",
            label: "Code Pattern",
            default: "\\b\\d{4,8}\\b",
            description: "Regex to extract verification code"
        },
        {
            name: "targetInput",
            type: "selector",
            label: "Target Input Field",
            required: true,
            description: "Input field to fill with code"
        },
        { name: "autoSubmit", type: "boolean", label: "Auto-submit after filling", default: false },
        { name: "submitDelay", type: "number", label: "Delay before submit (ms)", default: 500 },
        { name: "timeout", type: "number", label: "Timeout (seconds)", default: 300 },
        { name: "pollInterval", type: "number", label: "Poll Interval (seconds)", default: 5 },
        { name: "storeCode", type: "text", label: "Store code as (data key)" },
        { name: "saveToDataSource", type: "text", label: "Save to Data Source (name)" },
        { name: "dataSourceField", type: "text", label: "Data Source Field/Column" }
    ];

    /**
     * Extract verification code from email body
     */
    extractVerificationCode(text) {
        const { codePattern = "\\b\\d{4,8}\\b" } = this.params;

        console.log("[SMS Verification] ========================================");
        console.log("[SMS Verification] Full text to search:");
        console.log(text);
        console.log("[SMS Verification] Text length:", text.length);
        console.log("[SMS Verification] ========================================");

        try {
            // Strategy 1: Try to find 6-digit code first (most common for SMS)
            const sixDigitMatch = text.match(/\b(\d{6})\b/);
            if (sixDigitMatch) {
                const code = sixDigitMatch[1];
                // Make sure it's not a date or repetitive pattern
                if (!/^(\d)\1{5}$/.test(code) && !/^(19|20)\d{4}$/.test(code)) {
                    console.log(`[SMS Verification] ✓ Found 6-digit code: ${code}`);
                    return code;
                }
            }

            // Strategy 2: Look for code with keywords
            const keywordPatterns = [
                /(?:temporary code|verification code|access code|code)[\s\S]{0,50}?is[\s:]*(\d{4,8})/i,
                /is[\s:]*(\d{4,8})\b/i,
                /code[\s:]*(\d{4,8})\b/i
            ];

            for (let i = 0; i < keywordPatterns.length; i++) {
                const pattern = keywordPatterns[i];
                console.log(`[SMS Verification] Trying keyword pattern ${i + 1}: ${pattern}`);
                const match = text.match(pattern);
                if (match && match[1]) {
                    let code = match[1].replace(/\s/g, "");
                    if (/^\d{4,8}$/.test(code)) {
                        console.log(`[SMS Verification] ✓ Found code with keyword pattern ${i + 1}: ${code}`);
                        return code;
                    }
                }
            }

            console.log("[SMS Verification] No keyword matches found");

            // Strategy 2: Custom pattern from params
            if (codePattern !== "\\b\\d{4,8}\\b") {
                console.log(`[SMS Verification] Trying custom pattern: ${codePattern}`);
                const customPattern = new RegExp(codePattern, "i");
                const match = text.match(customPattern);
                if (match) {
                    const code = match[1] || match[0];
                    console.log(`[SMS Verification] ✓ Found code with custom pattern: ${code}`);
                    return code.replace(/\D/g, "");
                }
            }

            // Strategy 3: Find all digit sequences and filter out common non-codes
            console.log("[SMS Verification] Looking for all digit sequences (4-8 digits)...");
            const allDigits = text.match(/\b\d{4,8}\b/g);
            console.log(`[SMS Verification] Found sequences: ${JSON.stringify(allDigits)}`);

            if (allDigits && allDigits.length > 0) {
                // Filter out obvious non-codes
                const filtered = allDigits.filter((code) => {
                    // Exclude 000000, 111111, etc (repetitive patterns)
                    if (/^(\d)\1+$/.test(code)) {
                        console.log(`[SMS Verification]   Filtering out repetitive: ${code}`);
                        return false;
                    }
                    // Exclude dates (20xx, 19xx at start)
                    if (/^(19|20)\d{2}$/.test(code)) {
                        console.log(`[SMS Verification]   Filtering out date: ${code}`);
                        return false;
                    }
                    // Exclude obvious years
                    if (code.length === 4 && parseInt(code) >= 1900 && parseInt(code) <= 2100) {
                        console.log(`[SMS Verification]   Filtering out year: ${code}`);
                        return false;
                    }
                    console.log(`[SMS Verification]   Keeping: ${code}`);
                    return true;
                });

                console.log(`[SMS Verification] After filtering: ${JSON.stringify(filtered)}`);

                if (filtered.length > 0) {
                    console.log(`[SMS Verification] ✓ Using first filtered code: ${filtered[0]}`);
                    return filtered[0];
                }

                // If no filtered results, use first code anyway
                console.log(`[SMS Verification] No codes passed filter, using first: ${allDigits[0]}`);
                return allDigits[0];
            }

            console.log("[SMS Verification] ✗ No digit sequences found at all");
            return null;
        } catch (error) {
            console.error("[SMS Verification] Error extracting code:", error);
            return null;
        }
    }

    /**
     * Check if email matches SMS filters
     */
    matchesFilters(email) {
        console.log(`[SMS Verification] Checking email filters...`);
        console.log(`[SMS Verification]   Subject: ${email.subject}`);
        console.log(`[SMS Verification]   From: ${email.from}`);
        console.log(`[SMS Verification]   Date: ${email.date}`);

        const { smsFromRegex = ".*", maxAgeMinutes = 2 } = this.params;

        // Check email age - only accept emails from last few minutes
        if (email.date) {
            const emailAge = (Date.now() - new Date(email.date).getTime()) / 1000 / 60; // age in minutes
            console.log(`[SMS Verification]   Email age: ${emailAge.toFixed(1)} minutes`);
            if (emailAge > maxAgeMinutes) {
                console.log(`[SMS Verification] Email too old (>${maxAgeMinutes} minutes), skipping`);
                return false;
            }
        }

        // First, check parent class filters (subjectRegex, fromRegex, bodyRegex)
        if (!super.matchesFilters(email)) {
            console.log(`[SMS Verification] Failed parent filters`);
            return false;
        }

        // Check if from matches SMS gateway pattern
        const fromRegex = new RegExp(smsFromRegex, "i");
        if (!fromRegex.test(email.from)) {
            console.log(`[SMS Verification] From doesn't match SMS gateway: ${email.from}`);
            return false;
        }

        // Check if body contains digits (likely verification code)
        if (!/\b\d{4,8}\b/.test(email.body)) {
            console.log("[SMS Verification] No verification code pattern found in email body");
            return false;
        }

        console.log(`[SMS Verification] ✓ Email matches all SMS filters`);
        return true;
    }

    /**
     * Process SMS email and fill verification code
     */
    async processEmail(email, context) {
        console.log(`[SMS Verification] ========================================`);
        console.log(`[SMS Verification] Processing SMS email`);
        console.log(`[SMS Verification] Subject: ${email.subject}`);
        console.log(`[SMS Verification] From: ${email.from}`);
        console.log(`[SMS Verification] Body length: ${email.body.length}`);
        console.log(`[SMS Verification] ========================================`);

        // Extract verification code
        const code = this.extractVerificationCode(email.body);

        if (!code) {
            return {
                success: false,
                error: "Could not extract verification code from email",
                emailBody: email.body
            };
        }

        console.log(`[SMS Verification] ✓ Extracted code: ${code}`);

        // Store code in data object if requested
        if (this.params.storeCode && context.data) {
            context.data[this.params.storeCode] = code;
        }

        // Save to data source if specified
        if (this.params.saveToDataSource && this.params.dataSourceField) {
            try {
                const manager = context.dataSourceManager;
                if (manager) {
                    const dataSourceName = this.params.saveToDataSource;
                    const field = this.params.dataSourceField;

                    await manager.set(dataSourceName, field, code);
                    console.log(`[SMS Verification] Saved to data source ${dataSourceName}.${field}: ${code}`);
                } else {
                    console.warn(`[SMS Verification] Data source manager not available`);
                }
            } catch (err) {
                console.error(`[SMS Verification] Error saving to data source:`, err);
            }
        }

        // Fill the code into target input field
        const { targetInput, autoSubmit = false, submitDelay = 500 } = this.params;

        if (targetInput && context.helpers?.fillInput) {
            console.log(`[SMS Verification] Filling code into ${JSON.stringify(targetInput)}`);

            try {
                const fillResult = await context.helpers.fillInput(
                    targetInput,
                    code,
                    {
                        clear: true,
                        verify: false,
                        timeout: 10000
                    },
                    this.params.context
                );

                if (!fillResult.success) {
                    return {
                        success: false,
                        error: `Failed to fill input: ${fillResult.error}`,
                        code
                    };
                }

                console.log("[SMS Verification] ✓ Code filled successfully");

                // Auto-submit if requested
                if (autoSubmit) {
                    await new Promise((r) => setTimeout(r, submitDelay));

                    // Try to find and click submit button
                    const submitSelectors = [
                        'button[type="submit"]',
                        'input[type="submit"]',
                        'button:contains("Submit")',
                        'button:contains("Verify")',
                        'button:contains("Continue")'
                    ];

                    for (const selector of submitSelectors) {
                        try {
                            if (context.helpers?.clickElement) {
                                const clickResult = await context.helpers.clickElement(
                                    selector,
                                    { timeout: 2000 },
                                    this.params.context
                                );
                                if (clickResult.success) {
                                    console.log("[SMS Verification] ✓ Auto-submitted form");
                                    break;
                                }
                            }
                        } catch (e) {
                            // Try next selector
                        }
                    }
                }

                return {
                    success: true,
                    code,
                    filled: true,
                    autoSubmitted: autoSubmit,
                    email: {
                        subject: email.subject,
                        from: email.from,
                        date: email.date
                    }
                };
            } catch (error) {
                console.error("[SMS Verification] Error filling input:", error);
                return {
                    success: false,
                    error: error.message,
                    code
                };
            }
        } else {
            // No target input specified, just return the code
            return {
                success: true,
                code,
                filled: false,
                email: {
                    subject: email.subject,
                    from: email.from,
                    date: email.date
                }
            };
        }
    }

    async run(context) {
        const { email, targetInput } = this.params;

        console.log(`[Action sms-verification] Waiting for SMS at ${email}, will fill ${JSON.stringify(targetInput)}`);

        try {
            const result = await this.waitForEmail(context);

            return {
                ...result,
                timestamp: new Date().toISOString()
            };
        } catch (error) {
            console.error(`[Action sms-verification] Error:`, error);
            return {
                success: false,
                error: error.message || "Failed to process SMS verification"
            };
        }
    }
}

export default SmsVerificationAction;
