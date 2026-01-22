import EmailWaitAction from "./actions/emailWaitAction.js";

async function run() {
    const samples = [
        // 302-char verification email (no phone)
        `Assurance Wireless: DO NOT SHARE THIS VERIFICATION CODE. Assurance Wireless will NEVER ask you for this code UNLESS you contacted us. The temporary code to access your account is 224769. If you did not request this, ignore.`,
        // 66-char welcome with phone
        `Welcome to Assurance Wireless and your phone number is 18636622646. Your service is active.`,
        // Lyft short HTML-extracted example
        `Do not share this code with anyone. Lyft will never ask you for it. Your login code is 581870.`,
        // Another phone-like long string embedded
        `Welcome to Assurance Wireless and your phone number is 18638443633. Use it to sign in.`,
        // Raw long digits
        `Your account setup: phone=12626710458; please confirm.`
    ];

    const params = {
        // Example user pattern the user said they're using
        bodyExtractRegex: "phone number is (\\d{10,11})",
        // leave phoneExtractRegex empty to rely on bodyExtractRegex first
        phoneExtractRegex: "",
        storeExtracted: "extracted"
    };

    const action = new EmailWaitAction(params);

    for (let i = 0; i < samples.length; i++) {
        const body = samples[i];
        const email = { subject: `sample-${i + 1}`, from: "test@example.com", body, date: new Date() };
        const context = { data: {} };

        console.log(`\n--- Sample ${i + 1} ---`);
        console.log(body.substring(0, 200));

        try {
            const res = await action.processEmail(email, context);
            console.log("processEmail result:", res && res.success);
            console.log("context.data:", context.data);
        } catch (e) {
            console.error("Error processing sample:", e && e.message);
        }
    }
}

run().catch((e) => {
    console.error(e);
    process.exit(1);
});
