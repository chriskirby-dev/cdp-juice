import BaseAction from "./baseAction.js";

class StartAction extends BaseAction {
    static id = "start";

    static title = "Start Automation Session";

    static model = [
        {
            name: "url",
            type: "string",
            required: true,
            description: "Entrypoint URL",
            default: "http://www.google.com",
            field: {
                width: "100%",
                placeholder: "http://www.example.com",
                label: {
                    position: "top"
                }
            }
        },
        { name: "width", type: "integer", required: false, description: "Browser Width", default: 1280 },
        { name: "height", type: "integer", required: false, description: "Browser Height", default: 768 }
    ];

    constructor(params = {}) {
        super(params);
    }

    async run(context) {
        console.log("[Start action] params=", this.params);
    }

    // Optional: validate after run. Return truthy value if successful.
    async validate(context) {
        return true;
    }
}

export default StartAction;
