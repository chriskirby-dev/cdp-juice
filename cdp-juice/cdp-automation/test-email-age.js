import EmailWaitAction from "./actions/emailWaitAction.js";

(async function () {
    console.log("Running email age limit test...");

    const action = new EmailWaitAction({ emailAgeLimit: 2 });
    const startTime = Date.now();
    const ageLimitMinutes =
        action.params.emailAgeLimit !== undefined && action.params.emailAgeLimit !== null
            ? Number(action.params.emailAgeLimit)
            : 2;
    const minAcceptMs = startTime - ageLimitMinutes * 60 * 1000;

    const emailOld = { date: new Date(minAcceptMs - 60 * 1000), subject: "old" };
    const emailNew = { date: new Date(minAcceptMs + 60 * 1000), subject: "new" };
    const emailNoDate = { subject: "nodate" };

    function acceptEmail(email) {
        if (!email.date) return false;
        try {
            const emailMs = email.date && email.date.getTime ? email.date.getTime() : new Date(email.date).getTime();
            if (!Number.isFinite(emailMs)) return false;
            return emailMs >= minAcceptMs;
        } catch (e) {
            return false;
        }
    }

    console.log(`minAccept: ${new Date(minAcceptMs).toISOString()}`);
    console.log(`old email: ${emailOld.date.toISOString()} -> accepted? ${acceptEmail(emailOld)}`);
    console.log(`new email: ${emailNew.date.toISOString()} -> accepted? ${acceptEmail(emailNew)}`);
    console.log(`no-date email -> accepted? ${acceptEmail(emailNoDate)}`);

    process.exit(0);
})();
