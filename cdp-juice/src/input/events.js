class InputEvent {
    constructor(type, data, options = {}) {
        this.type = type;
        this.data = data;
        this.options = options;
    }
    toString() {
        return `${this.constructor.name}: ${this.type} - ${JSON.stringify(this.data)}`;
    }
    async send(target) {
        // Default implementation - subclasses should override
        throw new Error(`send() not implemented for ${this.constructor.name}`);
    }
}

class MouseEvent extends InputEvent {
    static allowedActions = ["move", "click", "down", "up", "wheel"];

    constructor(action, x, y, options = {}) {
        super("mouse", { action, x, y, ...options });
    }

    async send(target) {
        const { action, x, y, button = "left", clickCount = 1 } = this.data;

        let type = action;
        if (action === "move") type = "mouseMoved";
        else if (action === "down") type = "mousePressed";
        else if (action === "up") type = "mouseReleased";

        return target.send("Input.dispatchMouseEvent", { type, x, y, button, clickCount });
    }
}

class MouseMoveEvent extends MouseEvent {
    constructor(x, y) {
        super("move", x, y);
    }
}

class MouseClickEvent extends MouseEvent {
    constructor(x, y, button = "left", clickCount = 1) {
        super("click", x, y, { button, clickCount });
    }
}

class MouseWheelEvent extends MouseEvent {
    constructor(x, y, deltaX = 0, deltaY = 0) {
        super("wheel", x, y, { deltaX, deltaY });
    }
}

class KeyEvent extends InputEvent {
    static allowedActions = ["down", "up", "press"];

    constructor(action, key, options = {}) {
        super("keyboard", { action, key, ...options });
    }

    async send(target) {
        const { key } = this.data;
        const type = this.data.action === "down" ? "keyDown" : "keyUp";

        return target.send("Input.dispatchKeyEvent", {
            type,
            key,
            text: key.length === 1 ? key : undefined
        });
    }
}

class KeyPressEvent extends KeyEvent {
    constructor(key, options = {}) {
        super("press", key, options);
    }

    async send(target) {
        const { key } = this.data;

        // Key down
        await new KeyDownEvent(key, this.data).send(target);

        // Char event for printable characters
        if (key.length === 1) {
            await target.send("Input.dispatchKeyEvent", { type: "char", text: key });
        }

        // Randomized delay (50% to 150% of base delay)
        const baseDelay = this.data.delay || 50;
        const randomDelay = baseDelay * (0.5 + Math.random());
        await new Promise((resolve) => setTimeout(resolve, randomDelay));

        // Key up
        await new KeyUpEvent(key, this.data).send(target);
    }
}

class KeyDownEvent extends KeyEvent {
    constructor(key, options = {}) {
        super("down", key, options);
    }
}

class KeyUpEvent extends KeyEvent {
    constructor(key, options = {}) {
        super("up", key, options);
    }
}

class TouchEvent extends InputEvent {
    static allowedActions = ["start", "move", "end", "cancel"];

    constructor(action, x, y, options = {}) {
        super("touch", { action, x, y, ...options });
    }

    async send(target) {
        const { action, x, y } = this.data;
        return target.send("Input.dispatchTouchEvent", { type: action, touchPoints: [{ x, y }] });
    }
}

export {
    InputEvent,
    MouseEvent,
    MouseMoveEvent,
    MouseClickEvent,
    MouseWheelEvent,
    KeyEvent,
    KeyPressEvent,
    KeyDownEvent,
    KeyUpEvent
};
