import { KeyDownEvent, KeyUpEvent, KeyPressEvent } from "./events.js";

class Keyboard {
    pressedKeys = new Set();

    constructor(target) {
        this.target = target;
    }
    down(key) {
        this.pressedKeys.add(key);
        const downEvent = new KeyDownEvent(key);
        return downEvent.send(this.target);
    }
    up(key) {
        this.pressedKeys.delete(key);
        const upEvent = new KeyUpEvent(key);
        return upEvent.send(this.target);
    }
    press(key) {
        const pressEvent = new KeyPressEvent(key);
        return pressEvent.send(this.target);
    }
}

export default Keyboard;
