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
    async press(key) {
        const pressEvent = new KeyPressEvent(key);
        this.pressedKeys.add(key);
        await pressEvent.send(this.target);
        this.pressedKeys.delete(key);
    }

    /**
     * Type text with realistic human behavior (including occasional typos)
     */
    async type(text, options = {}) {
        const { delay = 150, delayVariation = 50, typoChance = 0.05 } = options;

        const nearbyKeys = {
            a: ["s", "q", "w"],
            b: ["v", "g", "h", "n"],
            c: ["x", "d", "f", "v"],
            d: ["s", "e", "r", "f", "c", "x"],
            e: ["w", "r", "d", "s"],
            f: ["d", "r", "t", "g", "v", "c"],
            g: ["f", "t", "y", "h", "b", "v"],
            h: ["g", "y", "u", "j", "n", "b"],
            i: ["u", "o", "k", "j"],
            j: ["h", "u", "i", "k", "n", "m"],
            k: ["j", "i", "o", "l", "m"],
            l: ["k", "o", "p"],
            m: ["n", "j", "k"],
            n: ["b", "h", "j", "m"],
            o: ["i", "p", "l", "k"],
            p: ["o", "l"],
            q: ["w", "a"],
            r: ["e", "t", "f", "d"],
            s: ["a", "w", "e", "d", "x", "z"],
            t: ["r", "y", "g", "f"],
            u: ["y", "i", "j", "h"],
            v: ["c", "f", "g", "b"],
            w: ["q", "e", "s", "a"],
            x: ["z", "s", "d", "c"],
            y: ["t", "u", "h", "g"],
            z: ["a", "s", "x"]
        };

        for (let i = 0; i < text.length; i++) {
            const char = text[i];

            // Occasionally make a typo (skip spaces)
            if (char !== " " && Math.random() < typoChance && nearbyKeys[char.toLowerCase()]) {
                const nearby = nearbyKeys[char.toLowerCase()];
                const wrongKey = nearby[Math.floor(Math.random() * nearby.length)];

                // Type wrong key
                await this.press(wrongKey);
                await this.wait(delay + (Math.random() * delayVariation * 2 - delayVariation));

                // Realize mistake, delete it
                await this.press("Backspace");
                await this.wait(delay * 0.5); // Shorter delay before correction
            }

            // Type the correct character
            await this.press(char);
            const randomDelay = delay + (Math.random() * delayVariation * 2 - delayVariation);
            await this.wait(randomDelay);
        }

        return { success: true, text, length: text.length };
    }

    /**
     * Wait helper
     */
    wait(ms) {
        return new Promise((resolve) => setTimeout(resolve, ms));
    }
}

export default Keyboard;
