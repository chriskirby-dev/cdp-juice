/**
 * Test authentication actions registration
 */
const registry = require("./actions/registry");

console.log("\n=== Testing Authentication Actions ===\n");

// Get all registered actions
const actions = registry.list();

console.log(`Total actions registered: ${actions.length}\n`);

// Check for authentication actions
const authActions = ["email-wait", "sms-verification", "2fa-auth"];
const missingActions = [];

authActions.forEach((actionId) => {
    const action = registry.get(actionId);
    if (action) {
        console.log(`✓ ${actionId} - ${action.title}`);
        console.log(`  Model fields: ${action.model.length}`);
        console.log(`  Class: ${action.klass.name}`);
        console.log("");
    } else {
        console.log(`✗ ${actionId} - NOT FOUND`);
        missingActions.push(actionId);
    }
});

// Test action details
console.log("=== Email Wait Action Details ===");
const emailWait = registry.get("email-wait");
if (emailWait) {
    console.log("Model:");
    emailWait.model.forEach((field) => {
        console.log(`  - ${field.name} (${field.type})${field.required ? " *required" : ""}`);
    });
}

console.log("\n=== SMS Verification Action Details ===");
const smsVerification = registry.get("sms-verification");
if (smsVerification) {
    console.log("Model:");
    smsVerification.model.forEach((field) => {
        console.log(`  - ${field.name} (${field.type})${field.required ? " *required" : ""}`);
    });
}

console.log("\n=== 2FA Auth Action Details ===");
const twoFactorAuth = registry.get("2fa-auth");
if (twoFactorAuth) {
    console.log("Model:");
    twoFactorAuth.model.forEach((field) => {
        console.log(`  - ${field.name} (${field.type})${field.required ? " *required" : ""}`);
    });
}

// Test instantiation
console.log("\n=== Testing Instantiation ===");

try {
    const EmailWaitAction = emailWait.klass;
    const instance1 = new EmailWaitAction({
        imapHost: "imap.gmail.com",
        email: "test@example.com",
        password: "test123"
    });
    console.log("✓ EmailWaitAction instantiated successfully");
} catch (e) {
    console.error("✗ EmailWaitAction instantiation failed:", e.message);
}

try {
    const SmsVerificationAction = smsVerification.klass;
    const instance2 = new SmsVerificationAction({
        email: "test@example.com",
        password: "test123",
        targetInput: { selector: "#code" }
    });
    console.log("✓ SmsVerificationAction instantiated successfully");
} catch (e) {
    console.error("✗ SmsVerificationAction instantiation failed:", e.message);
}

try {
    const TwoFactorAuthAction = twoFactorAuth.klass;
    const instance3 = new TwoFactorAuthAction({
        mode: "generate",
        secret: "TESTSECRET"
    });
    console.log("✓ TwoFactorAuthAction instantiated successfully");
} catch (e) {
    console.error("✗ TwoFactorAuthAction instantiation failed:", e.message);
}

// Summary
console.log("\n=== Summary ===");
console.log(`Total actions: ${actions.length}`);
console.log(`Authentication actions found: ${authActions.length - missingActions.length}/${authActions.length}`);

if (missingActions.length > 0) {
    console.log(`\n⚠ Missing actions: ${missingActions.join(", ")}`);
    process.exit(1);
} else {
    console.log("\n✓ All authentication actions registered successfully!");
    process.exit(0);
}
