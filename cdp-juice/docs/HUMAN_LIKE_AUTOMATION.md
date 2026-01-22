# Human-Like Automation Features

This document covers the new features that make automation more realistic and harder to detect.

## 1. Human-Like Mouse Movements

### Overview
Mouse movements now use bezier curves with random deviation instead of straight lines, making them indistinguishable from real human behavior.

### How It Works

**Bezier Curve Paths:**
- Control points are randomly positioned along the path
- Creates natural curved movements instead of straight lines
- Deviation increases in the middle of the movement (like real mouse movements)

**Micro-Jitter:**
- Small random deviations added during movement (±2px peak)
- Jitter peaks in the middle of the path, minimal at start/end
- Simulates natural hand shakiness

**Randomized Timing:**
- Each step duration varies by ±20%
- Prevents detection of uniform timing patterns

### Usage

```javascript
// Enable human-like movement (default)
await simulator.moveMouse(500, 300, {
    humanLike: true,        // Use bezier curves and jitter
    steps: 20,              // More steps = smoother movement
    duration: 300,          // Total duration in ms
    easing: 'easeInOut'     // Acceleration curve
});

// Disable for testing (straight line)
await simulator.moveMouse(500, 300, {
    humanLike: false
});
```

**Automatic Movement:**
All click and type actions automatically move the mouse to the element first, making the automation look like a real user navigating the page.

## 2. Randomized Keyboard Timing

### Overview
Keyboard events now have randomized delays between keystrokes, simulating human typing speed variations.

### How It Works

**Variable Delays:**
- Base delay: 50ms (configurable)
- Actual delay: 50% to 150% of base (25ms to 75ms default)
- Each keystroke has different timing
- Prevents detection of uniform typing patterns

### Usage

```javascript
// Human-like typing (default)
await simulator.type('Hello World', {
    humanLike: true,        // Randomize delays
    delay: 50,              // Base delay in ms
    waitForEvent: false
});

// Uniform timing (for testing)
await simulator.type('Hello World', {
    humanLike: false,
    delay: 50
});
```

**In Actions:**
The TypeAction automatically uses human-like timing when filling inputs.

## 3. Browser Resizing

### Overview
Control browser window size during workflows, both initially and mid-workflow.

### Initial Size

Set browser dimensions when running a workflow via the control panel:

1. Open http://localhost:3001
2. Set "Browser Size" fields (e.g., 1920×1080)
3. Run workflow - Chrome launches with specified size

Via API:
```javascript
await fetch('/api/run', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
        workflow: { ... },
        browserWidth: 1920,
        browserHeight: 1080
    })
});
```

### Resize Browser Action

Add a resize action in the middle of a workflow:

```javascript
{
    "action": "resize-browser",
    "params": {
        "width": 1024,
        "height": 768,
        "resetPosition": false
    }
}
```

**Parameters:**
- `width` - New window width in pixels
- `height` - New window height in pixels  
- `resetPosition` - If true, moves window to (0,0)

**Use Cases:**
- Test responsive layouts
- Simulate different screen sizes
- Trigger mobile vs desktop layouts
- Change viewport mid-workflow

## 4. Global Data Object

### Overview
A shared data store accessible to all actions within a workflow. Perfect for:
- Storing scraped data
- Passing values between actions
- Tracking workflow state
- Conditional logic based on extracted values

### How It Works

**Context Object:**
Every action receives a `context` object with:
```javascript
{
    target: ...,        // CDP target
    simulator: ...,     // InputSimulator instance
    helpers: { ... },   // Helper methods
    data: {}           // Global workflow data
}
```

The `data` object persists across all actions in a workflow.

### Actions

#### Set Data Action

Store a value in the global data object:

```javascript
{
    "action": "set-data",
    "params": {
        "key": "username",
        "value": "john_doe",
        "type": "string"    // string | number | boolean | json
    }
}
```

**Types:**
- `string` - Text value
- `number` - Numeric value (parsed with parseFloat)
- `boolean` - Boolean (true/false, 1/0)
- `json` - JSON object (parsed with JSON.parse)

#### Get Data Action

Retrieve and log a value from the data object:

```javascript
{
    "action": "get-data",
    "params": {
        "key": "username",
        "logValue": true    // Log to console
    }
}
```

Returns the value and lists all available keys.

#### Extract Text Action

Extract text from a page element and store it:

```javascript
{
    "action": "extract-text",
    "params": {
        "selector": "#price",
        "storeAs": "productPrice",
        "attribute": "",        // Empty = text content, or specify attribute name
        "trim": true           // Remove whitespace
    }
}
```

**Examples:**
```javascript
// Extract text content
{
    "selector": "h1.title",
    "storeAs": "pageTitle"
}

// Extract attribute
{
    "selector": "img.product",
    "storeAs": "imageUrl",
    "attribute": "src"
}

// Extract with text matching
{
    "selector": { "selector": "span", "text": "Price:", "match": "contains" },
    "storeAs": "price"
}
```

### Using Data in Custom Actions

```javascript
class MyAction extends BaseAction {
    async run(context) {
        // Read from data object
        const username = context.data?.username;
        
        // Write to data object
        if (!context.data) context.data = {};
        context.data.processedCount = (context.data.processedCount || 0) + 1;
        
        return { success: true };
    }
}
```

### Example Workflow

```json
{
    "name": "scrape-and-use-data",
    "steps": [
        {
            "action": "navigate",
            "params": { "url": "https://example.com/product/123" }
        },
        {
            "action": "extract-text",
            "params": {
                "selector": "h1.product-name",
                "storeAs": "productName"
            }
        },
        {
            "action": "extract-text",
            "params": {
                "selector": ".price",
                "storeAs": "price"
            }
        },
        {
            "action": "get-data",
            "params": {
                "key": "productName",
                "logValue": true
            }
        },
        {
            "action": "navigate",
            "params": { "url": "https://example.com/search" }
        },
        {
            "action": "type",
            "params": {
                "selector": "#search-input",
                "text": "{{productName}}"
            }
        }
    ]
}
```

**Note:** Variable interpolation like `{{productName}}` is not yet implemented, but you can create a custom action that reads from `context.data` and types the value.

## 5. Combined Example

Here's a realistic workflow using all the features:

```json
{
    "name": "realistic-automation",
    "steps": [
        {
            "action": "resize-browser",
            "params": { "width": 1440, "height": 900 }
        },
        {
            "action": "navigate",
            "params": { "url": "https://example.com/login" }
        },
        {
            "action": "wait",
            "params": { "duration": 1000 }
        },
        {
            "action": "click",
            "params": { "selector": "#username" }
        },
        {
            "action": "type",
            "params": {
                "selector": "#username",
                "text": "demo_user"
            }
        },
        {
            "action": "click",
            "params": { "selector": "#password" }
        },
        {
            "action": "type",
            "params": {
                "selector": "#password",
                "text": "secret123"
            }
        },
        {
            "action": "click",
            "params": { "selector": "button[type='submit']" }
        },
        {
            "action": "wait",
            "params": { "duration": 2000 }
        },
        {
            "action": "extract-text",
            "params": {
                "selector": ".welcome-message",
                "storeAs": "welcomeMessage"
            }
        },
        {
            "action": "get-data",
            "params": {
                "key": "welcomeMessage",
                "logValue": true
            }
        },
        {
            "action": "resize-browser",
            "params": { "width": 1024, "height": 768 }
        }
    ]
}
```

**Behavior:**
- Mouse moves with bezier curves and jitter to each element
- Typing has randomized delays between keystrokes
- Browser resizes at start and later in workflow
- Data extracted and stored for potential later use
- Indistinguishable from real user behavior

## Configuration

### Mouse Movement Settings

Adjust in `InputSimulator.moveMouse()`:
```javascript
{
    humanLike: true,        // Enable bezier + jitter
    steps: 20,              // Higher = smoother (10-30 recommended)
    duration: 300,          // Total movement time in ms
    easing: 'easeInOut'     // 'linear' | 'easeIn' | 'easeOut' | 'easeInOut'
}
```

### Keyboard Timing Settings

Adjust in `InputSimulator.type()`:
```javascript
{
    humanLike: true,        // Enable randomization
    delay: 50,              // Base delay in ms
    waitForEvent: false
}
```

Actual delays will range from `delay * 0.5` to `delay * 1.5`.

### Browser Size Defaults

Default sizes used when not specified:
- Width: 1280px
- Height: 720px

## Detection Avoidance

These features make automation harder to detect by:

1. **Variable Timing** - No uniform delays that bots typically use
2. **Natural Paths** - Bezier curves match real mouse trajectories
3. **Micro-Movements** - Jitter simulates hand shakiness
4. **Human Speed** - Typing delays match real human typing (40-100 WPM)
5. **Realistic Flow** - Mouse always moves to elements before clicking

**Anti-Detection Checklist:**
- ✅ Human-like mouse movements
- ✅ Randomized keyboard timing
- ✅ Variable step timing
- ✅ Natural acceleration/deceleration
- ✅ Micro-jitter during movement
- ✅ Mouse moves before every click
- ✅ Configurable browser size
- ✅ Data extraction and reuse

## Performance

**Mouse Movement:**
- 20 steps @ 300ms = ~15ms per step
- Negligible CPU overhead
- Visual feedback works seamlessly

**Keyboard:**
- Randomized delays add variety without significant slowdown
- Average typing speed: ~60 WPM with default settings

**Browser Resizing:**
- Instant operation via CDP
- No page reload required
- Works mid-workflow

## Future Enhancements

Potential improvements:
- [ ] Occasional off-target clicks (correct by moving back)
- [ ] Random mouse movements during wait times
- [ ] Typos and corrections (backspace + retype)
- [ ] Scroll jitter (small movements while scrolling)
- [ ] Variable acceleration curves per movement
- [ ] Context-aware speed (slow near buttons, fast in empty space)
- [ ] Template variable interpolation for data object
- [ ] Conditional actions based on data values
