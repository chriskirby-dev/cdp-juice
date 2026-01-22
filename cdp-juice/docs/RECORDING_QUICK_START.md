# Recording System Quick Start

## TL;DR

```javascript
import CDP from "./src/cdp/main.js";

// 1. Connect & open target
const cdp = new CDP(9222);
await cdp.connect();
const target = await cdp.targets.open({ url: "https://example.com" });

// 2. Record actions
await target.startRecording();
// ... user interacts with browser ...
const actions = await target.stopRecording();

// 3. Save for later
fs.writeFileSync("my-flow.json", JSON.stringify(actions, null, 2));

// 4. Replay anytime
await target.replayActions(actions);
```

## API Cheat Sheet

### Recording
```javascript
// Start capturing events
await target.startRecording();

// Stop and get actions
const actions = await target.stopRecording();
// Returns: [{ type: "click", selector: "button", ... }, ...]
```

### Replay
```javascript
// Normal speed
await target.replayActions(actions);

// 2x speed
await target.replayActions(actions, 2);

// Half speed
await target.replayActions(actions, 0.5);
```

### Action Types

| Action | Example |
|--------|---------|
| Navigate | `{ type: "navigate", url: "https://...", waitForLoad: true }` |
| Click | `{ type: "click", selector: "button#submit" }` |
| Type | `{ type: "type", selector: "input", text: "hello" }` |
| Press Key | `{ type: "pressKey", key: "Enter", modifiers: {...} }` |
| Mouse Move | `{ type: "mouseMove", x: 100, y: 200 }` |
| Scroll | `{ type: "scroll", x: 0, y: 500 }` |
| Wait | `{ type: "wait", duration: 1000 }` |

### Via WebSocket

```javascript
// Start
ws.send(JSON.stringify({ type: "start-recording", targetId: "..." }));

// Stop
ws.send(JSON.stringify({ type: "stop-recording", targetId: "..." }));

// Response
{
    type: "recording-stopped",
    actions: [...]
}

// Replay
ws.send(JSON.stringify({
    type: "replay-actions",
    targetId: "...",
    actions: [...],
    speed: 1
}));
```

## Common Patterns

### Login Flow
```javascript
await target.startRecording();

// User logs in...
// - Types username
// - Types password
// - Clicks submit

const loginActions = await target.stopRecording();
fs.writeFileSync("login.json", JSON.stringify(loginActions));

// Replay anytime
await target.replayActions(loginActions);
```

### Form Filling
```javascript
await target.startRecording();

// User fills form...
// - Types name
// - Types email
// - Selects dropdown
// - Checks checkbox
// - Submits

const formActions = await target.stopRecording();
```

### Multi-Step Workflow
```javascript
// Record each step separately
const step1 = await recordStep("Navigate to page");
const step2 = await recordStep("Fill form");
const step3 = await recordStep("Submit");

// Combine into workflow
const workflow = [...step1, ...step2, ...step3];

// Replay entire workflow
await target.replayActions(workflow);
```

## Event Types Captured

- ✅ Page navigation
- ✅ Page load complete
- ✅ Mouse clicks (with selector)
- ✅ Text input (with selector + value)
- ✅ Keyboard presses (with modifiers)
- ✅ Mouse movement (filtered by distance)
- ✅ Page scrolling
- ✅ Form submissions

## Tips

1. **Activate target first**
   ```javascript
   await target.activate();
   await target.startRecording();
   ```

2. **Add waits for stability**
   ```javascript
   actions.splice(2, 0, { type: "wait", duration: 1000 });
   ```

3. **Use stable selectors**
   ```html
   <button data-test="submit">Submit</button>
   ```
   ```javascript
   { type: "click", selector: "[data-test='submit']" }
   ```

4. **Filter mouse moves**
   ```javascript
   // Only significant moves (> 50px) are included automatically
   ```

5. **Handle dynamic content**
   ```javascript
   // Wait for element before action
   await target.simulator.waitForElement(selector);
   ```

## Troubleshooting

**No events captured?**
- Ensure target is activated: `await target.activate()`
- Check page loaded: wait 1-2 seconds after navigation
- Verify stealth script injected: check console for CDP logs

**Actions don't replay?**
- Check selectors are stable (not random IDs)
- Add explicit waits between actions
- Ensure page state matches recording

**Events missing?**
- CDP domains might not be enabled
- Page might be in iframe (need separate recording)
- Event occurred before recording started

## See Full Documentation

- [Complete Recording System Docs](./RECORDING_SYSTEM.md)
- [Implementation Details](./RECORDING_IMPLEMENTATION.md)
- [Test Example](../examples/test-recording.js)
