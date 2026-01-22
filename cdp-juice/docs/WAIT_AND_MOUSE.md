# Wait Action & Mouse Move Documentation

## Overview

Enhanced wait conditions and mouse movement capabilities for more sophisticated automation workflows.

## Wait Action

The wait action now supports 8 different wait types for maximum flexibility.

### Configuration

| Field | Type | Default | Description |
|-------|------|---------|-------------|
| type | select | duration | Type of wait condition |
| duration | number | 1000 | Milliseconds (for duration type) |
| selector | selector | - | Element selector (element/visible/disappear) |
| text | text | - | Text to search for (text type) |
| url | text | - | URL pattern (url type) |
| timeout | number | 30000 | Maximum wait time |
| pollInterval | number | 100 | Check interval for conditions |

### Wait Types

#### 1. Duration Wait

Wait for a specific amount of time.

```json
{
  "action": "wait",
  "params": {
    "type": "duration",
    "duration": 2000
  }
}
```

**Use cases:**
- Delay between actions
- Rate limiting
- Allowing animations to complete

#### 2. Element Wait

Wait for an element to exist in the DOM.

```json
{
  "action": "wait",
  "params": {
    "type": "element",
    "selector": { "selector": "#dynamic-content" },
    "timeout": 10000
  }
}
```

**Use cases:**
- Dynamically loaded content
- Single Page Applications (SPA)
- AJAX responses

#### 3. Visible Wait

Wait for an element to be visible (not display:none, visibility:hidden, or opacity:0).

```json
{
  "action": "wait",
  "params": {
    "type": "visible",
    "selector": { "selector": ".modal-dialog" },
    "timeout": 5000
  }
}
```

**Checks:**
- `display !== 'none'`
- `visibility !== 'hidden'`
- `opacity !== '0'`
- `width > 0 && height > 0`

**Use cases:**
- Modal dialogs
- Dropdown menus
- Tooltips
- Fade-in animations

#### 4. Disappear Wait

Wait for an element to be removed from the DOM.

```json
{
  "action": "wait",
  "params": {
    "type": "disappear",
    "selector": { "selector": ".loading-spinner" },
    "timeout": 30000
  }
}
```

**Use cases:**
- Loading indicators
- Progress bars
- Temporary notifications
- Fade-out animations

#### 5. Text Wait

Wait for specific text to appear anywhere on the page.

```json
{
  "action": "wait",
  "params": {
    "type": "text",
    "text": "Success",
    "timeout": 10000
  }
}
```

**Features:**
- Case-insensitive search
- Searches entire page body
- Includes visible and hidden text

**Use cases:**
- Success messages
- Error messages
- Dynamic content updates
- Status changes

#### 6. URL Wait

Wait for the URL to match a pattern (regex or substring).

```json
{
  "action": "wait",
  "params": {
    "type": "url",
    "url": "/dashboard",
    "timeout": 10000
  }
}
```

**Regex example:**
```json
{
  "action": "wait",
  "params": {
    "type": "url",
    "url": "^https://example\\.com/profile/\\d+$",
    "timeout": 5000
  }
}
```

**Use cases:**
- Navigation completion
- URL-based routing (SPAs)
- Redirect confirmation
- Query parameter changes

#### 7. Network Idle Wait

Wait for network activity to stop for 500ms.

```json
{
  "action": "wait",
  "params": {
    "type": "networkIdle",
    "timeout": 10000
  }
}
```

**Features:**
- Tracks HTTP requests/responses via CDP
- Waits for 500ms of no activity
- Fallback to 1-second wait if Network domain unavailable

**Use cases:**
- API calls completion
- Image/resource loading
- Background data fetching
- Lazy loading

#### 8. Page Load Wait

Wait for the page to fully load (`document.readyState === 'complete'`).

```json
{
  "action": "wait",
  "params": {
    "type": "pageLoad",
    "timeout": 30000
  }
}
```

**Features:**
- Listens for `window.load` event
- Checks `document.readyState`
- Returns immediately if already loaded

**Use cases:**
- After navigation
- IFrame loading
- Initial page load
- DOM ready state

### Best Practices

**Chaining Waits:**
```json
[
  { "action": "navigate", "params": { "url": "..." } },
  { "action": "wait", "params": { "type": "pageLoad" } },
  { "action": "wait", "params": { "type": "networkIdle" } },
  { "action": "wait", "params": { "type": "visible", "selector": "#content" } }
]
```

**Appropriate Timeouts:**
- Fast interactions: 5-10 seconds
- API calls: 10-30 seconds
- Large file uploads: 60+ seconds

**Polling Interval:**
- Default (100ms): Good for most cases
- Faster (50ms): Quick interactions
- Slower (500ms): Reduce CPU usage

## Mouse Move Action

Move the mouse cursor with human-like movements or hover over elements.

### Configuration

| Field | Type | Default | Description |
|-------|------|---------|-------------|
| mode | select | element | Movement mode (element/coordinates) |
| selector | selector | - | Element to hover (element mode) |
| x | number | - | X coordinate (coordinates mode) |
| y | number | - | Y coordinate (coordinates mode) |
| humanLike | boolean | true | Use bezier curves and jitter |
| duration | number | 300 | Movement duration (ms) |
| offsetX | number | 0 | X offset from element center |
| offsetY | number | 0 | Y offset from element center |
| timeout | number | 10000 | Element wait timeout |

### Modes

#### Element Mode

Move to the center of an element (with optional offset).

```json
{
  "action": "mouse-move",
  "params": {
    "mode": "element",
    "selector": { "selector": ".dropdown-toggle" },
    "humanLike": true,
    "duration": 400
  }
}
```

**With offset:**
```json
{
  "action": "mouse-move",
  "params": {
    "mode": "element",
    "selector": { "selector": "#button" },
    "offsetX": 10,
    "offsetY": -5,
    "humanLike": true
  }
}
```

**Use cases:**
- Hover menus
- Tooltips
- Preview on hover
- Drag and drop preparation

#### Coordinates Mode

Move to specific screen coordinates.

```json
{
  "action": "mouse-move",
  "params": {
    "mode": "coordinates",
    "x": 500,
    "y": 300,
    "humanLike": true,
    "duration": 500
  }
}
```

**Use cases:**
- Canvas interactions
- Game automation
- Precise positioning
- Off-element movements

### Human-like Movement

When `humanLike: true` (default):

- **Bezier curves**: Smooth, natural paths
- **Random control points**: Varies each movement
- **Micro-jitter**: ±2px deviation (peaks at midpoint)
- **Variable timing**: ±20% speed variation

**Disable for straight lines:**
```json
{
  "action": "mouse-move",
  "params": {
    "mode": "element",
    "selector": { "selector": "#target" },
    "humanLike": false
  }
}
```

### Movement Duration

Controls movement speed:

- **Fast (100-200ms)**: Quick interactions
- **Normal (300-400ms)**: Natural speed (default)
- **Slow (500-1000ms)**: Careful/precise movements

```json
{
  "action": "mouse-move",
  "params": {
    "mode": "element",
    "selector": { "selector": "#menu" },
    "duration": 600
  }
}
```

## Navigate Action

Enhanced with automatic page load waiting.

### Configuration

| Field | Type | Default | Description |
|-------|------|---------|-------------|
| url | text | - | URL to navigate to |
| waitForLoad | boolean | true | Wait for page load completion |
| timeout | number | 30000 | Page load timeout |

### Basic Usage

```json
{
  "action": "navigate",
  "params": {
    "url": "https://example.com"
  }
}
```

**Automatically waits for:**
- `document.readyState === 'complete'`
- `window.load` event

### Skip Load Wait

For immediate proceeding (not recommended):

```json
{
  "action": "navigate",
  "params": {
    "url": "https://example.com",
    "waitForLoad": false
  }
}
```

### Custom Timeout

```json
{
  "action": "navigate",
  "params": {
    "url": "https://slow-site.com",
    "waitForLoad": true,
    "timeout": 60000
  }
}
```

## Complete Examples

### Hover Menu Interaction

```json
[
  {
    "action": "navigate",
    "params": { "url": "https://example.com" }
  },
  {
    "action": "wait",
    "params": { "type": "pageLoad" }
  },
  {
    "action": "mouse-move",
    "params": {
      "mode": "element",
      "selector": { "selector": "#menu-button" },
      "humanLike": true,
      "duration": 400
    }
  },
  {
    "action": "wait",
    "params": {
      "type": "visible",
      "selector": { "selector": ".dropdown-menu" },
      "timeout": 2000
    }
  },
  {
    "action": "mouse-move",
    "params": {
      "mode": "element",
      "selector": { 
        "selector": ".dropdown-item",
        "text": "Settings",
        "match": "contains"
      },
      "duration": 300
    }
  },
  {
    "action": "click",
    "params": {
      "selector": {
        "selector": ".dropdown-item",
        "text": "Settings"
      }
    }
  }
]
```

### Dynamic Content Loading

```json
[
  {
    "action": "navigate",
    "params": { "url": "https://spa-app.com" }
  },
  {
    "action": "click",
    "params": { "selector": { "selector": "#load-more" } }
  },
  {
    "action": "wait",
    "params": {
      "type": "element",
      "selector": { "selector": ".new-content" },
      "timeout": 10000
    }
  },
  {
    "action": "wait",
    "params": { "type": "networkIdle" }
  },
  {
    "action": "wait",
    "params": {
      "type": "visible",
      "selector": { "selector": ".new-content" }
    }
  }
]
```

### Form with Loading States

```json
[
  {
    "action": "type",
    "params": {
      "selector": { "selector": "#username" },
      "text": "user@example.com"
    }
  },
  {
    "action": "click",
    "params": { "selector": { "selector": "#submit" } }
  },
  {
    "action": "wait",
    "params": {
      "type": "visible",
      "selector": { "selector": ".loading-spinner" },
      "timeout": 2000
    }
  },
  {
    "action": "wait",
    "params": {
      "type": "disappear",
      "selector": { "selector": ".loading-spinner" },
      "timeout": 30000
    }
  },
  {
    "action": "wait",
    "params": {
      "type": "text",
      "text": "Success",
      "timeout": 5000
    }
  },
  {
    "action": "wait",
    "params": {
      "type": "url",
      "url": "/dashboard"
    }
  }
]
```

### Canvas Drawing Simulation

```json
[
  {
    "action": "mouse-move",
    "params": {
      "mode": "coordinates",
      "x": 100,
      "y": 100,
      "humanLike": true
    }
  },
  {
    "action": "click",
    "params": {
      "selector": { "selector": "canvas" }
    }
  },
  {
    "action": "mouse-move",
    "params": {
      "mode": "coordinates",
      "x": 200,
      "y": 150,
      "humanLike": true,
      "duration": 800
    }
  },
  {
    "action": "mouse-move",
    "params": {
      "mode": "coordinates",
      "x": 150,
      "y": 200,
      "humanLike": true,
      "duration": 600
    }
  }
]
```

## Tips & Best Practices

### Wait Action

1. **Always set appropriate timeouts** - Don't rely on defaults for slow operations
2. **Use specific wait types** - More reliable than generic duration waits
3. **Chain waits for complex conditions** - pageLoad → networkIdle → element
4. **Consider polling interval** - Balance between responsiveness and CPU usage

### Mouse Move

1. **Use element mode when possible** - More reliable than coordinates
2. **Enable humanLike for realism** - Harder to detect as automation
3. **Adjust duration based on distance** - Longer movements = longer duration
4. **Use offsets for precision** - Fine-tune hover position

### Navigate

1. **Keep waitForLoad enabled** - Ensures page is ready
2. **Increase timeout for slow sites** - Avoid premature failures
3. **Follow with networkIdle wait** - For SPA/AJAX heavy sites

## Troubleshooting

### Wait Timeouts

**Problem:** Wait actions timing out

**Solutions:**
- Increase timeout value
- Check element selector is correct
- Verify page is actually loading content
- Use browser dev tools to inspect

### Mouse Move Not Working

**Problem:** Mouse not moving to element

**Solutions:**
- Verify element exists and is visible
- Check selector is correct
- Increase timeout for element wait
- Try coordinates mode as fallback

### Page Load Hangs

**Problem:** Navigate action waiting forever

**Solutions:**
- Set reasonable timeout (30s default)
- Check network connection
- Verify URL is accessible
- Use waitForLoad: false if page never finishes loading (streams, etc.)

## Performance Considerations

- **Duration waits**: No performance impact
- **Element/visible waits**: Low impact (100ms polling)
- **Network idle**: Moderate impact (CDP event tracking)
- **Human-like mouse**: Low impact (bezier calculation)

## Future Enhancements

- [ ] Wait for specific network requests
- [ ] Wait for JavaScript execution
- [ ] Wait for animation completion
- [ ] Mouse move along path (multiple points)
- [ ] Drag and drop actions
- [ ] Custom wait conditions (function evaluation)
