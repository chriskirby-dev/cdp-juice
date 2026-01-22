class VirtualElement {
    constructor(target, selector) {
        this._target = target;
        this._selector = selector;

        this.attributers = {};

        if (this._target && this._selector) {
            this.pull();
        }
    }

    async getAttribute(name) {
        if (this.attributers[name]) {
            return await this.attributers[name](this._selector);
        }
    }

    setAttribute(name, func) {
        this.attributers[name] = func;
        this.dirty.attributes.changed[name] = func;
    }

    removeAttribute(name) {
        delete this.attributers[name];
        this.dirty.attributes.removed.push(name);
    }

    pull() {}

    push() {
        if (this.dirty.attributes) {
            const attrChanges = this.dirty.attributes;
            const promises = [];
        }
    }
}
