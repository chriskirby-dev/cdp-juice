# Visual Overlay Debugging Guide

## Overview
The visual overlay system displays cursor movements, clicks, and element highlights during automation. If the overlay isn't showing, follow this guide to diagnose the issue.

## Quick Test

Run the test script to see detailed diagnostics:

```bash
node cdp-automation/test-visual-overlay.js
```

This will:
1. Launch Chrome with a clean profile
2. Navigate to the demo page
3. Enable visual feedback with detailed logging
4. Add a red test box to verify script injection works
5. Test cursor movement and clicks
6. Display diagnostic information about the overlay state

## Expected Behavior

When the overlay is working correctly, you should see:
- ✓ A **pink circular cursor** that moves around the screen
- ✓ **Green ripple effects** when clicks occur
- ✓ **Yellow highlights** around elements being interacted with
- ✓ **Action labels** showing what's happening

## Common Issues & Solutions

### 1. Checkbox Not Checked

**Symptom:** No overlay appears, no console logs about overlay initialization

**Solution:** 
- Open `http://localhost:3001` in your browser
- Make sure the "Visual Feedback" checkbox is **checked** (it should be by default)
- The checkbox is at the top of the workflow editor

### 2. DOM Not Ready

**Symptom:** Console shows "document.body does not exist" or overlay elements not created

**Solution:** 
- The updated code now waits for DOM to be ready before injecting
- If you still see this, the page might be using a complex loading mechanism
- Try adding a longer delay in your workflow before the first action

### 3. CSP Blocking Script Injection

**Symptom:** No console logs from `[CDP Overlay]`, silent failure

**Solution:**
- Some websites have Content Security Policy that blocks injected scripts
- Check browser DevTools console for CSP errors
- Test with `demo.html` first (no CSP) to verify overlay works
- For production sites, this may be expected behavior

### 4. Z-Index Issues

**Symptom:** Overlay logs show success but nothing visible on screen

**Solution:**
- The overlay now uses `z-index: 2147483647` with `!important`
- Check if the target page has elements with higher z-index
- Inspect the overlay element in DevTools to verify styles are applied

### 5. Page Compatibility

**Symptom:** Works on some pages but not others

**Solution:**
- Some pages (like `about:blank` or `chrome://`) cannot be injected
- Navigate to a real HTTP/HTTPS page first
- Wait for page load to complete before enabling visual feedback

## Console Logs to Check

When visual feedback is enabled, you should see these logs:

```
[Visual Overlay] Starting initialization with options: {...}
[Visual Overlay] Waiting for DOM to be ready...
[Visual Overlay] DOM is ready, proceeding with overlay injection
[Visual Overlay] Script injected, result: success
[CDP Overlay] Script executing...
[CDP Overlay] document.body exists, proceeding...
[CDP Overlay] Initializing overlay...
[CDP Overlay] Overlay container created and appended to body
[CDP Overlay] Cursor element created and appended to overlay
[CDP Overlay] Initialized successfully
[Visual Overlay] Verification: { overlayExists: true, overlayVisible: true, ... }
[Visual Overlay] ✓ Overlay is visible and ready
```

If you see error logs instead, they'll tell you what went wrong.

## Manual Verification

You can manually check if the overlay exists by running this in the browser DevTools console:

```javascript
// Check if overlay exists
console.log('Overlay:', document.getElementById('__cdp_overlay__'));
console.log('Cursor:', document.getElementById('__cdp_cursor__'));
console.log('API:', window.__CDP_OVERLAY_API__);

// Test cursor movement (if API exists)
if (window.__CDP_OVERLAY_API__) {
    window.__CDP_OVERLAY_API__.moveCursor(640, 360);
    window.__CDP_OVERLAY_API__.showClick(640, 360);
}
```

## Improvements Made

The overlay system has been enhanced with:

1. **DOM Ready Check** - Waits for `document.readyState` before injection
2. **Better Error Handling** - Clear error messages for common issues
3. **!important CSS** - Prevents style conflicts with page CSS
4. **Detailed Logging** - Shows exactly what's happening during initialization
5. **Return Values** - Script returns 'success' or 'already_initialized'
6. **Verification Check** - Confirms overlay was created and is visible

## Still Having Issues?

If the overlay still isn't showing after trying these solutions:

1. Run the test script: `node cdp-automation/test-visual-overlay.js`
2. Check the console logs for ERROR messages
3. Verify the checkbox is checked in the UI
4. Test on `http://localhost:3001/demo.html` first
5. Look for the red test box - if you see it, script injection works
6. Check if the cursor element exists in DevTools Elements tab

## Technical Details

### How It Works

1. **Initialization**: `simulator.enableVisualFeedback()` is called
2. **DOM Check**: Waits for `document.readyState` to be ready
3. **Script Injection**: Injects overlay script via `Runtime.evaluate` CDP command
4. **Element Creation**: Creates `div#__cdp_overlay__` and `div#__cdp_cursor__`
5. **API Exposure**: Exposes `window.__CDP_OVERLAY_API__` for programmatic control
6. **Verification**: Checks that overlay exists and is visible

### Key Files

- `src/input/visualOverlay.js` - Main overlay implementation
- `src/input/simulator.js` - Simulator that uses the overlay
- `cdp-automation/server.js` - Server that enables visual feedback for workflows
- `cdp-automation/public/index.html` - UI with visual feedback checkbox

### CSS Structure

The overlay uses:
- Fixed positioning (covers entire viewport)
- `pointer-events: none` (doesn't block clicks)
- Maximum z-index (appears above everything)
- Absolute positioned cursor (moves within overlay)

The cursor and effects are positioned absolutely within the overlay container.
