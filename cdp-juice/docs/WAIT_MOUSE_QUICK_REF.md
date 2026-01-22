# Wait & Mouse Move Quick Reference

## Wait Action - 8 Types

### 1. Duration
```json
{ "action": "wait", "params": { "type": "duration", "duration": 2000 } }
```

### 2. Element (exists in DOM)
```json
{ "action": "wait", "params": { "type": "element", "selector": "#id", "timeout": 10000 } }
```

### 3. Visible (display, visibility, opacity, size)
```json
{ "action": "wait", "params": { "type": "visible", "selector": ".modal" } }
```

### 4. Disappear (removed from DOM)
```json
{ "action": "wait", "params": { "type": "disappear", "selector": ".spinner" } }
```

### 5. Text (appears on page)
```json
{ "action": "wait", "params": { "type": "text", "text": "Success" } }
```

### 6. URL (matches pattern)
```json
{ "action": "wait", "params": { "type": "url", "url": "/dashboard" } }
```

### 7. Network Idle (no activity for 500ms)
```json
{ "action": "wait", "params": { "type": "networkIdle", "timeout": 10000 } }
```

### 8. Page Load (document ready)
```json
{ "action": "wait", "params": { "type": "pageLoad" } }
```

## Mouse Move Action - 2 Modes

### Element Mode (hover)
```json
{
  "action": "mouse-move",
  "params": {
    "mode": "element",
    "selector": { "selector": "#menu" },
    "humanLike": true,
    "duration": 400
  }
}
```

### Coordinates Mode
```json
{
  "action": "mouse-move",
  "params": {
    "mode": "coordinates",
    "x": 500,
    "y": 300,
    "humanLike": true
  }
}
```

## Navigate Action (Enhanced)

### With auto page load wait
```json
{
  "action": "navigate",
  "params": {
    "url": "https://example.com",
    "waitForLoad": true,
    "timeout": 30000
  }
}
```

## Common Patterns

### Hover Menu
```json
[
  { "action": "mouse-move", "params": { "mode": "element", "selector": "#menu" } },
  { "action": "wait", "params": { "type": "visible", "selector": ".dropdown" } },
  { "action": "click", "params": { "selector": ".dropdown-item" } }
]
```

### Dynamic Content
```json
[
  { "action": "click", "params": { "selector": "#load-more" } },
  { "action": "wait", "params": { "type": "element", "selector": ".new-content" } },
  { "action": "wait", "params": { "type": "networkIdle" } }
]
```

### Loading State
```json
[
  { "action": "click", "params": { "selector": "#submit" } },
  { "action": "wait", "params": { "type": "visible", "selector": ".spinner" } },
  { "action": "wait", "params": { "type": "disappear", "selector": ".spinner" } },
  { "action": "wait", "params": { "type": "text", "text": "Complete" } }
]
```

## Parameters

| Action | Parameter | Type | Default | Description |
|--------|-----------|------|---------|-------------|
| wait | type | select | duration | Wait type |
| wait | timeout | number | 30000 | Max wait time (ms) |
| wait | pollInterval | number | 100 | Check interval (ms) |
| mouse-move | mode | select | element | Movement mode |
| mouse-move | humanLike | boolean | true | Bezier curves |
| mouse-move | duration | number | 300 | Movement time (ms) |
| navigate | waitForLoad | boolean | true | Wait for page |
| navigate | timeout | number | 30000 | Load timeout (ms) |

## Tips

✓ Use specific wait types instead of duration when possible  
✓ Enable humanLike for realistic mouse movements  
✓ Chain waits: pageLoad → networkIdle → element  
✓ Set appropriate timeouts (fast: 5s, slow: 30s+)  
✓ Navigate automatically waits for page load  
✓ Mouse move waits for element before moving
