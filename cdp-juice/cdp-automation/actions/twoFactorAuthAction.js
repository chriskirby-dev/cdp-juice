/**
 * TwoFactorAuthAction - Generate and use 2FA TOTP codes
 * Supports both creating new 2FA secrets and generating codes from existing secrets
 */
import BaseAction from "./baseAction.js";

class TwoFactorAuthAction extends BaseAction {
    static id = "2fa-auth";
    static title = "2FA Authentication";
    static model = [
        {
            name: "mode",
            type: "select",
            label: "Mode",
            options: ["generate", "create-new"],
            default: "generate",
            required: true
        },
        {
            name: "secret",
            type: "text",
            label: "2FA Secret/Key",
            description: "Base32 secret key (e.g., from QR code)"
        },
        {
            name: "issuer",
            type: "text",
            label: "Issuer",
            default: "Service",
            description: "Service name (for new secrets)"
        },
        { name: "account", type: "text", label: "Account", description: "Account name/email (for new secrets)" },
        { name: "targetInput", type: "selector", label: "Target Input Field", description: "Input to fill with code" },
        { name: "autoSubmit", type: "boolean", label: "Auto-submit after filling", default: false },
        { name: "submitDelay", type: "number", label: "Delay before submit (ms)", default: 500 },
        { name: "storeCode", type: "text", label: "Store code as (data key)" },
        { name: "storeSecret", type: "text", label: "Store secret as (data key)", description: "For new secrets" },
        { name: "storeQrUrl", type: "text", label: "Store QR URL as (data key)", description: "For new secrets" }
    ];

    constructor(params) {
        super(params);
        this.speakeasy = null;
        this.qrcode = null;
    }

    /**
     * Load required modules
     */
    async loadModules() {
        if (this.speakeasy && this.qrcode) {
            return { speakeasy: this.speakeasy, qrcode: this.qrcode };
        }

        try {
            this.speakeasy = require("speakeasy");
            this.qrcode = require("qrcode");
            return { speakeasy: this.speakeasy, qrcode: this.qrcode };
        } catch (e) {
            throw new Error("Required modules not installed. Run: npm install speakeasy qrcode");
        }
    }

    /**
     * Create new 2FA secret
     */
    async createNewSecret(context) {
        const { issuer = "Service", account = "user" } = this.params;
        const { speakeasy } = await this.loadModules();

        console.log(`[2FA Auth] Creating new 2FA secret for ${issuer} - ${account}`);

        // Generate new secret
        const secret = speakeasy.generateSecret({
            name: `${issuer} (${account})`,
            issuer: issuer,
            length: 32
        });

        console.log("[2FA Auth] ✓ Secret generated");
        console.log(`[2FA Auth] Secret: ${secret.base32}`);
        console.log(`[2FA Auth] OTPAuth URL: ${secret.otpauth_url}`);

        // Generate QR code
        let qrDataUrl = null;
        try {
            const qrcode = require("qrcode");
            qrDataUrl = await qrcode.toDataURL(secret.otpauth_url);
            console.log("[2FA Auth] ✓ QR code generated");
        } catch (e) {
            console.warn("[2FA Auth] Could not generate QR code:", e.message);
        }

        // Store in data object if requested
        if (context.data) {
            if (this.params.storeSecret) {
                context.data[this.params.storeSecret] = secret.base32;
            }
            if (this.params.storeQrUrl && qrDataUrl) {
                context.data[this.params.storeQrUrl] = qrDataUrl;
            }
        }

        return {
            success: true,
            mode: "create-new",
            secret: secret.base32,
            otpauthUrl: secret.otpauth_url,
            qrDataUrl,
            issuer,
            account
        };
    }

    /**
     * Generate TOTP code from secret
     */
    async generateCode(context) {
        let { secret } = this.params;
        const { speakeasy } = await this.loadModules();

        // Try to get secret from data object if not provided
        if (!secret && this.params.storeSecret && context.data) {
            secret = context.data[this.params.storeSecret];
            if (secret) {
                console.log("[2FA Auth] Using secret from data object");
            }
        }

        if (!secret) {
            return {
                success: false,
                error: "No 2FA secret provided. Either set secret parameter or use create-new mode first."
            };
        }

        console.log(`[2FA Auth] Generating TOTP code from secret`);

        // Generate TOTP code
        const token = speakeasy.totp({
            secret: secret,
            encoding: "base32"
        });

        console.log(`[2FA Auth] ✓ Generated code: ${token}`);

        // Calculate time remaining
        const epoch = Math.round(Date.now() / 1000);
        const timeStep = 30; // TOTP time step (usually 30 seconds)
        const timeRemaining = timeStep - (epoch % timeStep);

        console.log(`[2FA Auth] Code valid for ${timeRemaining} more seconds`);

        // Store code in data object if requested
        if (this.params.storeCode && context.data) {
            context.data[this.params.storeCode] = token;
        }

        // Fill into target input if specified
        const { targetInput, autoSubmit = false, submitDelay = 500 } = this.params;

        if (targetInput && context.helpers?.fillInput) {
            console.log(`[2FA Auth] Filling code into ${JSON.stringify(targetInput)}`);

            try {
                const fillResult = await context.helpers.fillInput(
                    targetInput,
                    token,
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
                        code: token
                    };
                }

                console.log("[2FA Auth] ✓ Code filled successfully");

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
                                    console.log("[2FA Auth] ✓ Auto-submitted form");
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
                    mode: "generate",
                    code: token,
                    timeRemaining,
                    filled: true,
                    autoSubmitted: autoSubmit
                };
            } catch (error) {
                console.error("[2FA Auth] Error filling input:", error);
                return {
                    success: false,
                    error: error.message,
                    code: token
                };
            }
        } else {
            // No target input, just return the code
            return {
                success: true,
                mode: "generate",
                code: token,
                timeRemaining,
                filled: false
            };
        }
    }

    async run(context) {
        const { mode = "generate" } = this.params;

        console.log(`[Action 2fa-auth] Mode: ${mode}`);

        try {
            if (mode === "create-new") {
                return await this.createNewSecret(context);
            } else {
                return await this.generateCode(context);
            }
        } catch (error) {
            console.error(`[Action 2fa-auth] Error:`, error);
            return {
                success: false,
                error: error.message || "Failed to process 2FA authentication"
            };
        }
    }
}

export default TwoFactorAuthAction;
