class InputEvent {
    constructor(type, data) {
        this.type = type;
        this.data = data;
    }
    toString() {
        return `${this.constructor.name}: ${this.type} - ${JSON.stringify(this.data)}`;
    }
    send(target) {
        console.log(`Sending event to target: ${target}`);
        // Implementation to send the event to the target system would go here
    }
}

class MouseEvent extends InputEvent {
    static allowedActions = ["move", "click", "down", "up", "wheel"];
    constructor(action, x, y, options = {}) {
        super("mouse", { action, x, y, ...options });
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
}

class KeyPressEvent extends KeyEvent {
    constructor(key, options = {}) {
        super("press", key, options);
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
}

export function sendInputEvent(event, target = null) {
    console.log(`Sending input event: ${event.toString()}`);
    // Implementation to send the event to the target system would go here
    let method = "";
    switch(event.type) {
        case "mouse":
            // Handle mouse event
            method = "Input.dispatchMouseEvent";
            break;
        case "keyboard":
            // Handle keyboard event
            method = "Input.dispatchKeyEvent";
            break;
        case "touch":
            // Handle touch event
            method = "Input.dispatchTouchEvent";
            break;
        default:
            throw new Error("Unknown event type");
    }

    target.send(method, event.data);
}   

export { InputEvent, MouseEvent, MouseMoveEvent, MouseClickEvent, MouseWheelEvent, KeyEvent, KeyPressEvent, KeyDownEvent, KeyUpEvent };
