# Element Picker - Pure CDP Implementation

## Overview

The element picker feature allows users to visually select elements from the browser page without typing selectors manually. This implementation uses **pure Chrome DevTools Protocol (CDP)** without injecting any scripts into the page.

## Architecture

### CDP Domains Used

1. **Overlay Domain**
   - `Overlay.enable` - Enables overlay features
   - `Overlay.setInspectMode` - Activates native element picker (same as Chrome DevTools)
   - `Overlay.inspectNodeRequested` - Event fired when user clicks an element
   - `Overlay.disable` - Cleans up overlay mode

2. **DOM Domain**
   - `DOM.enable` - Enables DOM inspection
   - `DOM.describeNode` - Gets node information (tag, attributes, parent)
   - `DOM.requestChildNodes` - Gets child nodes for traversal

### No Script Injection

Unlike traditional element pickers that inject JavaScript into the page, this implementation:
- ✅ Uses CDP's native `Overlay.setInspectMode` with `'searchForNode'` mode
- ✅ Generates selectors from CDP's `DOM.describeNode` responses
- ✅ No modification to page DOM or JavaScript context
- ✅ Works exactly like Chrome DevTools' element inspector

## Flow

### 1. User Clicks "Locate" Button

When editing a selector field, clicking the **Locate** button:

```javascript
// In app.js
locateBtn.onclick = async (ev) => {
    // POST to /api/inspect/start with mode: 'overlay'
    const r = await fetch('/api/inspect/start', {
        method: 'POST',
        body: JSON.stringify({ mode: 'overlay' })
    });
    const { sessionId } = await r.json();
    
    // Poll for selected element
    pollForSelection(sessionId);
};
```

### 2. Server Activates CDP Overlay

The server enables CDP's native element picker:

```javascript
// In server.js
await globalRawWs.send('Overlay.enable', {});
await globalRawWs.send('DOM.enable', {});

await globalRawWs.send('Overlay.setInspectMode', {
    mode: 'searchForNode',
    highlightConfig: {
        showInfo: true,
        contentColor: { r: 255, g: 235, b: 59, a: 0.28 },
        borderColor: { r: 255, g: 193, b: 7, a: 0.9 }
    }
});
```

### 3. User Hovers and Clicks Element

- Chrome automatically highlights elements on hover (yellow overlay)
- When user clicks, CDP fires `Overlay.inspectNodeRequested` event
- Server receives the event with `backendNodeId`

### 4. Selector Generation via CDP

Server generates selector using only CDP commands:

```javascript
const overlayHandler = async (method, params) => {
    if (method === 'Overlay.inspectNodeRequested') {
        const { backendNodeId } = params;
        
        // Get node details via CDP
        const describeResp = await globalRawWs.send('DOM.describeNode', {
            backendNodeId
        });
        
        const node = describeResp.node;
        const tagName = node.nodeName.toLowerCase();
        const attrs = parseAttributes(node.attributes);
        
        // Generate selector
        let selector;
        if (attrs.id) {
            selector = `#${attrs.id}`;
        } else if (attrs.class) {
            const classes = attrs.class.split(/\s+/);
            selector = `${tagName}.${classes[0]}`;
        } else {
            // Build hierarchical path
            selector = buildPath(node);
        }
        
        // Disable inspect mode
        await globalRawWs.send('Overlay.setInspectMode', {
            mode: 'none'
        });
        
        // Send selector to frontend
        session.queue.push({ selector });
    }
};
```

### 5. Frontend Updates Input Field

The polling loop detects the selector and updates the field:

```javascript
const poll = async () => {
    const pj = await fetch(`/api/inspect/poll?sessionId=${sessionId}`);
    const events = pj.events;
    
    if (events.length) {
        const { selector } = events[0];
        cssInput.value = selector; // Update input field
        
        // Stop session
        await fetch('/api/inspect/stop', {
            method: 'POST',
            body: JSON.stringify({ sessionId })
        });
    }
};
```

## Selector Generation Strategy

The selector generation prioritizes uniqueness and simplicity:

1. **ID Selector** (highest priority)
   ```css
   #myButton
   ```

2. **Tag + Class Selector**
   ```css
   button.primary
   ```

3. **Hierarchical Path** (fallback)
   ```css
   div.container > section > button:nth-of-type(1)
   ```

### Attributes Parsing

CDP returns attributes as a flat array: `[name, value, name, value, ...]`

```javascript
const attrs = {};
for (let i = 0; i < node.attributes.length; i += 2) {
    attrs[node.attributes[i]] = node.attributes[i + 1];
}
```

### Path Building

For elements without ID/class, build hierarchical path:

```javascript
const path = [];
let currentNodeId = nodeId;

for (let level = 0; level < 5; level++) {
    const n = await globalRawWs.send('DOM.describeNode', {
        nodeId: currentNodeId
    });
    
    if (n.node.nodeName === 'html') break;
    
    path.unshift(buildSegment(n.node));
    currentNodeId = n.node.parentNode.nodeId;
}

return path.join(' > ');
```

## API Endpoints

### POST /api/inspect/start

Start an inspection session.

**Request:**
```json
{
    "mode": "overlay"
}
```

**Response:**
```json
{
    "ok": true,
    "sessionId": "s-1234567890-9876",
    "mode": "overlay"
}
```

### GET /api/inspect/poll?sessionId={id}

Poll for selected elements.

**Response:**
```json
{
    "ok": true,
    "events": [
        {
            "session": "s-1234567890-9876",
            "selector": "button.submit"
        }
    ]
}
```

### POST /api/inspect/stop

Stop inspection session and cleanup.

**Request:**
```json
{
    "sessionId": "s-1234567890-9876"
}
```

**Response:**
```json
{
    "ok": true
}
```

## Cleanup

When stopping a session, the server:

1. Removes event handlers
2. Disables Overlay inspect mode: `Overlay.setInspectMode({ mode: 'none' })`
3. Disables Overlay domain: `Overlay.disable()`
4. Deletes session from memory

## Benefits Over Script Injection

### Security
- No foreign code in page context
- No DOM pollution
- No event listener interference

### Reliability
- Works on any page (even CSP-protected)
- No conflicts with page JavaScript
- Uses browser's native implementation

### Performance
- No script parsing/execution overhead
- No memory leaks from injected handlers
- Instant cleanup

## Usage in Workflow Editor

1. Create a new action (e.g., Click, Type)
2. Find a selector field parameter
3. Click the **Locate** button next to the input
4. Modal overlay appears: "Click target element in the debug browser"
5. Switch to Chrome debug window (opened by workflow execution)
6. Hover over elements - they highlight in yellow
7. Click the target element
8. Selector appears in the input field automatically
9. Continue editing the action

## Troubleshooting

### "Failed to start inspector"
- Ensure a workflow has been run at least once to attach Chrome
- Check that `globalRawWs` is connected

### Selector not generated
- Check server logs for CDP errors
- Verify Overlay and DOM domains are enabled
- Try clicking the element again

### Inspect mode doesn't activate
- Chrome must have an active page target
- Ensure WebSocket connection is established
- Check browser console for errors

## Implementation Files

- **Server:** `cdp-automation/server.js` (lines 787-890)
  - `/api/inspect/start` endpoint (overlay mode)
  - `Overlay.inspectNodeRequested` event handler
  - Selector generation logic

- **Frontend:** `cdp-automation/public/app.js` (lines 1077-1118)
  - Locate button click handler
  - Polling loop
  - UI modal overlay

## Future Enhancements

- [ ] Copy selector to clipboard option
- [ ] Show element preview/details
- [ ] Support for iframe element selection
- [ ] Multiple selector strategies (XPath, data attributes)
- [ ] Selector validation and testing
