# Visual Feedback Overlay for CDP Automation

A real-time visual feedback system for Chrome DevTools Protocol automation, similar to Electron's transparent overlay windows. Shows mouse movements, clicks, element highlights, and action labels during automation execution.

## Features

- **Animated Cursor**: Shows mouse position during automation with smooth animations
- **Click Ripples**: Visual ripple effects when clicks occur
- **Element Highlights**: Highlights elements being interacted with (yellow border + glow)
- **Action Labels**: Floating text showing what action is being performed
- **Customizable**: Configure colors, visibility of each feature
- **Non-Intrusive**: Overlay doesn't interfere with automation (pointer-events: none)

## Architecture

The visual overlay is injected directly into the target page via CDP's `Runtime.evaluate`. It creates a fixed-position overlay div that sits on top of all page content but doesn't block interactions.

### Components

1. **VisualOverlay Class** (`src/input/visualOverlay.js`)
   - Manages overlay injection and controls
   - Provides API for cursor, clicks, highlights, actions
   - Handles overlay lifecycle (initialize, show, hide, remove)

2. **InputSimulator Integration** (`src/input/simulator.js`)
   - Automatically calls overlay methods during automation
   - `moveMouse()` → updates cursor position
   - `click()` → shows click ripple
   - `clickElement()` → highlights element + shows label
   - `fillInput()` → highlights input + shows typing label

3. **Control Panel UI** (`cdp-automation/public/`)
   - Checkbox to enable/disable visual feedback
   - Options for customizing appearance
   - Integrates with workflow execution

## Usage

### Via Control Panel

1. Open the control panel: `http://localhost:3001`
2. Check the "Visual Feedback" checkbox at the top
3. Run any workflow - you'll see visual indicators in Chrome

### Via API

```javascript
// Enable visual feedback
await fetch('http://localhost:3001/api/visual-feedback', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
        enable: true,
        options: {
            showCursor: true,
            showClicks: true,
            showHighlights: true,
            showLabels: true,
            cursorColor: '#FF0066',
            clickColor: '#00FF88',
            highlightColor: '#FFD700'
        }
    })
});

// Run workflow with visual feedback
await fetch('http://localhost:3001/api/run', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
        workflow: { ... },
        visualFeedback: true
    })
});
```

### Programmatically

```javascript
import InputSimulator from './src/input/simulator.js';

// Create simulator
const simulator = new InputSimulator(target);
await simulator.initialize();

// Enable visual feedback
await simulator.enableVisualFeedback({
    showCursor: true,
    showClicks: true,
    showHighlights: true,
    showLabels: true,
    cursorColor: '#FF0066',    // Pink cursor
    clickColor: '#00FF88',      // Green click ripples
    highlightColor: '#FFD700'   // Gold element highlights
});

// Now all automation will show visual feedback
await simulator.clickElement('button#submit');
await simulator.fillInput('#username', 'demo@example.com');
await simulator.moveMouse(500, 500);
await simulator.click(500, 500);

// Disable visual feedback
await simulator.disableVisualFeedback();
```

### Manual Control

```javascript
// Enable feedback
await simulator.enableVisualFeedback();

// Move cursor
await simulator.visualOverlay.moveCursor(x, y);

// Show click ripple
await simulator.visualOverlay.showClick(x, y);

// Highlight element
await simulator.visualOverlay.highlightElement('button.login', 'Login Button');

// Show action label
await simulator.visualOverlay.showAction('Submitting form...', 2000);

// Hide overlay (but keep in DOM)
await simulator.visualOverlay.hide();

// Show overlay again
await simulator.visualOverlay.show();

// Remove overlay completely
await simulator.visualOverlay.remove();
```

## Options

```javascript
{
    showCursor: true,           // Show animated cursor
    showClicks: true,           // Show click ripple effects
    showHighlights: true,       // Highlight elements being interacted with
    showLabels: true,           // Show action labels above highlights
    cursorColor: '#FF0066',     // Cursor border color
    clickColor: '#00FF88',      // Click ripple color
    highlightColor: '#FFD700'   // Element highlight color
}
```

## Demo

Run the visual overlay demo:

```bash
node examples/test-visual-overlay.js
```

This will:
1. Launch Chrome
2. Navigate to Google
3. Show cursor movement in a circle
4. Demonstrate click ripple effects
5. Highlight search elements
6. Show action labels
7. Perform a real search with visual feedback

## How It Works

### Injection

The overlay is injected via CDP's `Runtime.evaluate`:

```javascript
await target.eval(`
    (function() {
        // Create overlay container
        const overlay = document.createElement('div');
        overlay.id = '__cdp_overlay__';
        overlay.style.cssText = 'position: fixed; top: 0; left: 0; ...';
        
        // Create cursor element
        const cursor = document.createElement('div');
        cursor.style.cssText = 'position: absolute; ...';
        overlay.appendChild(cursor);
        
        // Expose API
        window.__CDP_OVERLAY_API__ = {
            moveCursor: (x, y) => { ... },
            showClick: (x, y) => { ... },
            highlightElement: (selector, label) => { ... },
            showAction: (text, duration) => { ... }
        };
        
        document.body.appendChild(overlay);
    })();
`);
```

### Communication

The `VisualOverlay` class communicates with the injected overlay via `Runtime.evaluate`:

```javascript
async moveCursor(x, y) {
    await this.target.eval(`
        window.__CDP_OVERLAY_API__.moveCursor(${x}, ${y});
    `);
}
```

### Animations

CSS animations are injected with the overlay:

```css
@keyframes cdp-click-ripple {
    0% { width: 10px; height: 10px; opacity: 1; }
    100% { width: 50px; height: 50px; opacity: 0; }
}

@keyframes cdp-highlight-pulse {
    0%, 100% { opacity: 0.8; }
    50% { opacity: 1; }
}
```

## Comparison to Electron Overlays

| Feature | Electron Transparent Window | CDP Visual Overlay |
|---------|----------------------------|-------------------|
| Implementation | Native OS window | Injected DOM overlay |
| Transparency | True transparency | Simulated via fixed position |
| Performance | Native performance | Minimal overhead |
| Cross-platform | OS-dependent | Works everywhere CDP works |
| Setup complexity | Requires Electron app | Just import and use |
| Browser support | Electron only | Any Chrome/Chromium browser |

## Troubleshooting

### Overlay not appearing

- Ensure visual feedback is enabled: `await simulator.enableVisualFeedback()`
- Check browser console for errors
- Verify the page has loaded: `await simulator.waitForElement('body')`

### Overlay appears but doesn't update

- Check that `visualFeedbackEnabled` is true on simulator
- Verify target wrapper has `eval()` method
- Ensure page hasn't navigated (overlay needs re-injection after navigation)

### Overlay interferes with page

- Should never happen - overlay has `pointer-events: none`
- If it does, file a bug report

### Performance issues

- Disable cursor tracking: `showCursor: false`
- Reduce highlight duration
- Only enable feedback when needed

## Future Enhancements

- [ ] Screenshot capture with overlays baked in
- [ ] Video recording of automation with visual feedback
- [ ] Configurable animation speeds and durations
- [ ] Custom cursor icons (hand pointer for clicks, text cursor for typing)
- [ ] Element selector preview (hover to see selector path)
- [ ] Action timeline/playback UI
- [ ] Export visual feedback as GIF/MP4
- [ ] Multi-frame/tab support with labeled overlays
- [ ] Selector validation visualization (red border if not found)

## License

MIT
