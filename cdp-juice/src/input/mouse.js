import { MouseEvent, MouseMoveEvent, MouseClickEvent } from "./events.js";

function lerp(start, end, t) {
    return start + (end - start) * t;
}

if (!requestAnimationFrame) {
    var requestAnimationFrame = function (callback) {
        return setTimeout(callback, 1000 / 60);
    };
}

class Mouse {
    x = 0;
    y = 0;
    button = {
        left: false,
        middle: false,
        right: false
    };

    constructor(target) {
        this.target = target;
    }

    down(button = "left") {
        const downEvent = new MouseEvent("down", this.x, this.y, { button });
        return downEvent.send(this.target);
    }

    up(button = "left") {
        const upEvent = new MouseEvent("up", this.x, this.y, { button });
        return upEvent.send(this.target);
    }

    click(button = "left", clickCount = 1) {
        const clickEvent = new MouseClickEvent(this.x, this.y, { button, clickCount });
        return clickEvent.send(this.target);
    }

    moveTo(x, y) {
        const moveEvent = new MouseMoveEvent(x, y);
        return moveEvent.send(this.target).then((success) => {
            if (success) {
                this.x = x;
                this.y = y;
            }
        });
    }

    move(x, y, duration = 100) {
        const start = { time: Date.now(), x: this.x, y: this.y };
        const end = { x, y };
        const steps = 10;

        async function step() {
            const progress = Math.min(1, (Date.now() - start.time) / duration);
            const currX = lerp(start.x, end.x, progress);
            const currY = lerp(start.y, end.y, progress);
            await this.moveTo(currX, currY);
            if (progress < 1) {
                requestAnimationFrame(step.bind(this));
            } else {
                return Promise.resolve();
            }
        }

        return new Promise((resolve) => {
            step.call(this).then(resolve);
        });
    }
}

export default Mouse;
