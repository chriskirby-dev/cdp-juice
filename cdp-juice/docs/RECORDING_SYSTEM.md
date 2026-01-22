# Recording System Documentation

## Overview

The recording system captures user interactions in the browser and converts them into replayable workflow actions. It consists of three main components:

1. **EventMonitor** - Captures raw browser events using CDP
2. **Target** - Manages recording lifecycle and event-to-action conversion
3. **InputSimulator** - Replays captured actions

## Architecture

```
Browser Events → EventMonitor → Target → Actions → InputSimulator → Browser
                 (capture)    (convert)  (replay)
```

## Recording Flow

### 1. Start Recording

```javascript
const target = await cdp.targets.open({ url: "https://example.com" });
await target.startRecording();
```

**What happens:**
- Creates an EventMonitor instance if it doesn't exist
- Enables CDP domains: Page, Runtime, Network
- Injects stealth monitoring script into the page
- Sets up CDP event listeners for:
  - Page navigation (`Page.frameNavigated`)
  - Page load complete (`Page.loadEventFired`)
  - User interactions via `Runtime.bindingCalled`

### 2. Event Capture

The EventMonitor captures these event types:

| Event Type | Trigger | Data Captured |
|------------|---------|---------------|
| `navigation` | Page navigation | URL, viewport size |
| `pageLoadStart` | Frame navigation | URL, frame info |
| `pageLoadComplete` | Load event fired | Viewport size |
| `click` | Mouse click | X, Y, selector, element text |
| `input` | Text input | Selector, value |
| `keypress` | Keyboard | Key, modifiers |
| `mouseMove` | Mouse movement | From/to coordinates, distance |
| `scroll` | Page scroll | X, Y position |
| `formSubmit` | Form submission | Form selector |

**Stealth Mode:**
- Uses isolated world execution context (invisible to page scripts)
- Binding name: `__cdp__`
- No DOM modifications
- No console output

### 3. Stop Recording

```javascript
const actions = await target.stopRecording();
```

**What happens:**
- Stops the EventMonitor
- Retrieves captured events
- Converts events to workflow actions using `eventsToActions()`
- Returns array of action objects

## Event to Action Conversion

The `Target.eventsToActions()` method converts raw events into structured actions:

### Navigation Events

```javascript
// Event
{ type: "navigation", url: "https://example.com", timestamp: 1000 }

// Action
{ type: "navigate", url: "https://example.com", waitForLoad: true }
```

### Click Events

```javascript
// Event
{ type: "click", selector: "button#submit", x: 100, y: 200, timestamp: 2000 }

// Action
{
    type: "click",
    selector: "button#submit",
    x: 100,
    y: 200,
    wait: 1000  // Time since previous event
}
```

### Input Events

```javascript
// Event
{ type: "input", selector: "input#email", value: "user@example.com", timestamp: 3000 }

// Action
{
    type: "type",
    selector: "input#email",
    text: "user@example.com",
    wait: 1000
}
```

### Keyboard Events

```javascript
// Event
{
    type: "keypress",
    key: "Enter",
    ctrl: false,
    alt: false,
    shift: false,
    meta: false,
    timestamp: 4000
}

// Action
{
    type: "pressKey",
    key: "Enter",
    modifiers: { ctrl: false, alt: false, shift: false, meta: false },
    wait: 1000
}
```

### Mouse Move Events

```javascript
// Event
{
    type: "mouseMove",
    from: { x: 100, y: 100 },
    to: { x: 200, y: 200 },
    distance: 141,
    timestamp: 5000
}

// Action (only if distance > 50px)
{ type: "mouseMove", x: 200, y: 200, wait: 1000 }
```

### Scroll Events

```javascript
// Event
{ type: "scroll", x: 0, y: 500, timestamp: 6000 }

// Action
{ type: "scroll", x: 0, y: 500, wait: 1000 }
```

## Action Replay

### Replaying Actions

```javascript
await target.replayActions(actions, speed = 1);
```

**Parameters:**
- `actions` - Array of action objects
- `speed` - Playback speed multiplier (default: 1, faster: 2, slower: 0.5)

**What happens:**
- Iterates through actions sequentially
- Applies wait delays (adjusted by speed)
- Executes each action using InputSimulator
- Handles errors gracefully (logs and continues)

### Action Types Supported

| Action Type | Implementation | CDP Method |
|-------------|----------------|------------|
| `navigate` | Page.navigate + wait for load event | `Page.navigate` |
| `click` | Click element by selector or coordinates | `Input.dispatchMouseEvent` |
| `type` | Fill input field with text | `Runtime.evaluate` |
| `pressKey` | Press key with modifiers | `Input.dispatchKeyEvent` |
| `mouseMove` | Move mouse with bezier curve | `Input.dispatchMouseEvent` |
| `scroll` | Scroll page | `Input.synthesizeScrollGesture` |
| `wait` | Pause execution | `setTimeout` |

## Usage Examples

### Basic Recording

```javascript
import CDP from "./src/cdp/main.js";

// Connect
const cdp = new CDP(9222);
await cdp.connect();

// Open target
const target = await cdp.targets.open({ url: "https://example.com" });

// Start recording
await target.startRecording();

// ... user performs actions in browser ...

// Stop and get actions
const actions = await target.stopRecording();
console.log("Captured:", actions);
```

### Recording with Manual Actions

```javascript
// Start recording
await target.startRecording();

// Simulate actions
await target.simulator.clickElement("button#submit");
await target.simulator.fillInput("input#email", "test@example.com");
await target.simulator.pressKey("Enter");

// Stop recording
const actions = await target.stopRecording();
```

### Replay Recorded Actions

```javascript
// Replay at normal speed
await target.replayActions(actions);

// Replay at 2x speed
await target.replayActions(actions, 2);

// Replay at half speed
await target.replayActions(actions, 0.5);
```

### Save and Load Actions

```javascript
import fs from "fs";

// Save actions
fs.writeFileSync("recording.json", JSON.stringify(actions, null, 2));

// Load and replay
const savedActions = JSON.parse(fs.readFileSync("recording.json", "utf8"));
await target.replayActions(savedActions);
```

## Integration with cdp-automation

The recording system is fully integrated with the cdp-automation workflow engine:

### Via WebSocket Control Server

```javascript
// Client sends message
ws.send(JSON.stringify({ type: "start-recording", targetId: "..." }));

// Perform actions...

// Client requests stop
ws.send(JSON.stringify({ type: "stop-recording", targetId: "..." }));

// Server responds with actions
{
    type: "recording-stopped",
    actions: [
        { type: "click", selector: "button", ... },
        { type: "type", text: "hello", ... }
    ]
}
```

### Via Web UI

The public/app.js control panel provides buttons for:
- Start Recording
- Stop Recording
- Replay Actions
- Save/Load Recordings

## Advanced Features

### Filtering Events

Modify `eventsToActions()` to filter unwanted events:

```javascript
eventsToActions(events) {
    // Filter out mouse moves less than 100px
    events = events.filter(e =>
        e.type !== "mouseMove" || e.distance > 100
    );
    
    // Continue conversion...
}
```

### Custom Action Types

Add custom action types in `replayActions()`:

```javascript
case "customAction":
    console.log("Executing custom action");
    await this.simulator.customMethod(action.params);
    break;
```

### Event Preprocessing

Modify events before conversion:

```javascript
async stopRecording() {
    const events = await this.monitor.stop();
    
    // Remove duplicate clicks
    const filtered = events.filter((e, i, arr) =>
        e.type !== "click" ||
        i === 0 ||
        arr[i - 1].type !== "click" ||
        e.selector !== arr[i - 1].selector
    );
    
    return this.eventsToActions(filtered);
}
```

## Troubleshooting

### No Events Captured

**Check:**
- CDP domains enabled (Page, Runtime, Network)
- Stealth script injected successfully
- Runtime.bindingCalled events firing
- Browser is in active tab

**Solution:**
```javascript
// Ensure target is activated
await target.activate();
await target.startRecording();
```

### Events Missing

**Possible causes:**
- Event fired before monitoring started
- Event type not supported
- Stealth script not loaded in iframe

**Solution:**
- Wait for page load before starting recording
- Check `capturedEvents` array directly
- Inject monitor into iframes

### Actions Don't Replay Correctly

**Check:**
- Selectors are stable (not dynamic IDs)
- Element timing (waits sufficient)
- Page state matches recording

**Solution:**
```javascript
// Add explicit waits
actions.splice(1, 0, { type: "wait", duration: 1000 });

// Use more specific selectors
{ type: "click", selector: "button[data-test='submit']" }
```

## API Reference

### Target Methods

#### `startRecording()`
Start capturing events.

**Returns:** `Promise<void>`

#### `stopRecording()`
Stop capturing and convert to actions.

**Returns:** `Promise<Action[]>`

#### `replayActions(actions, speed)`
Replay captured actions.

**Parameters:**
- `actions` - Array of action objects
- `speed` - Speed multiplier (default: 1)

**Returns:** `Promise<void>`

#### `eventsToActions(events)`
Convert raw events to actions.

**Parameters:**
- `events` - Array of event objects

**Returns:** `Action[]`

### EventMonitor Methods

#### `start()`
Begin monitoring events.

**Returns:** `Promise<void>`

#### `stop()`
Stop monitoring and return events.

**Returns:** `Promise<Event[]>`

#### `captureEvent(event)`
Manually add an event.

**Parameters:**
- `event` - Event object

#### `getEvents()`
Get captured events without stopping.

**Returns:** `Event[]`

### Action Object Schema

```typescript
type Action = {
    type: "navigate" | "click" | "type" | "pressKey" | "mouseMove" | "scroll" | "wait";
    wait?: number;  // Milliseconds since previous action
} & (
    | { type: "navigate"; url: string; waitForLoad: boolean }
    | { type: "click"; selector?: string; x?: number; y?: number }
    | { type: "type"; selector: string; text: string }
    | { type: "pressKey"; key: string; modifiers: Modifiers }
    | { type: "mouseMove"; x: number; y: number }
    | { type: "scroll"; x: number; y: number }
    | { type: "wait"; duration: number }
);
```

## Best Practices

1. **Always activate target before recording**
```javascript
await target.activate();
await target.startRecording();
```

2. **Add explicit waits for stability**
```javascript
actions.push({ type: "wait", duration: 1000 });
```

3. **Use data attributes for selectors**
```html
<button data-test="submit">Submit</button>
```
```javascript
{ type: "click", selector: "[data-test='submit']" }
```

4. **Handle dynamic content**
```javascript
// Wait for element before clicking
await target.simulator.waitForElement(selector);
await target.simulator.clickElement(selector);
```

5. **Save recordings for reuse**
```javascript
const recording = {
    name: "Login Flow",
    url: "https://example.com/login",
    actions: actions
};
fs.writeFileSync("login-flow.json", JSON.stringify(recording, null, 2));
```

## See Also

- [EventMonitor Implementation](../src/input/recorder.js)
- [Target Implementation](../src/cdp/target.js)
- [InputSimulator Documentation](HUMAN_LIKE_AUTOMATION.md)
- [Control Server API](../src/cdp/targetControlServer.js)
