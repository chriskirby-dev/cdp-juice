# CDP Automation Control Panel - Complete Feature Set

A powerful, undetectable browser automation framework built on Chrome DevTools Protocol with human-like behavior.

## 🎯 Key Features

### 1. Human-Like Mouse Movements ✨
- **Bezier curve paths** instead of straight lines
- **Random control points** for natural variation
- **Micro-jitter** (±2px) simulating hand shakiness
- **Variable timing** (±20% per step)
- Automatically moves mouse before every action

### 2. Randomized Keyboard Timing ⌨️
- **Variable delays** between keystrokes (50%-150% of base)
- Simulates realistic typing speed (40-100 WPM)
- No detectable patterns

### 3. Visual Feedback Overlay 👁️
- **Animated cursor** following mouse movements
- **Click ripples** showing where clicks occur
- **Element highlights** showing what's being interacted with
- **Action labels** displaying current operation

### 4. Browser Resizing 📐
- Set initial window size when launching
- Resize browser mid-workflow with action
- Perfect for responsive testing

### 5. Global Workflow Data 💾
- **Shared data object** accessible to all actions
- **Set/Get/Extract** data between actions
- Perfect for scraping and dynamic workflows

### 6. Control Panel UI 🎛️
- Visual workflow editor
- Playhead for action selection
- Model-driven forms
- Real-time workflow execution

## 🚀 Quick Start

### Installation

```bash
cd cdp-automation
npm install
```

### Start the Server

```bash
node server.js
```

Server runs at: **http://localhost:3001**

### Create Your First Workflow

1. Open http://localhost:3001
2. Click "Insert Above" to add actions
3. Select action type (click, type, navigate, etc.)
4. Fill in parameters
5. Enable "Visual Feedback" to watch automation
6. Set browser size (optional)
7. Click "Run workflow"

## 📚 Documentation

- **[HUMAN_LIKE_AUTOMATION.md](../docs/HUMAN_LIKE_AUTOMATION.md)** - Complete guide to realistic automation features
- **[VISUAL_FEEDBACK.md](../docs/VISUAL_FEEDBACK.md)** - Visual overlay system documentation
- **[AUTHENTICATION_ACTIONS.md](../docs/AUTHENTICATION_ACTIONS.md)** - Email monitoring, SMS verification, and 2FA
- **[IMPLEMENTATION_SUMMARY.md](../docs/IMPLEMENTATION_SUMMARY.md)** - Technical implementation details

## 🎬 Demo Workflows

### Basic Demo
**File:** `workflows/demo-with-visual-feedback.json`
- Fills form on demo page
- Shows visual feedback
- Demonstrates cursor movements and clicks

### Realistic Demo with Data
**File:** `workflows/realistic-demo-with-data.json`
- Human-like mouse movements
- Randomized keyboard timing
- Browser resizing
- Data extraction and storage
- Complete realistic automation

### Run Demo

```bash
# Make sure server is running
node server.js

# Open control panel
# http://localhost:3001

# Load workflow: realistic-demo-with-data.json
# Enable "Visual Feedback"
# Click "Run workflow"
```

## 🎮 Available Actions

### Navigation
- **navigate** - Navigate to URL with page load wait
  - Parameters: url, waitForLoad (default: true), timeout
  - Automatically waits for page to fully load before proceeding

- **wait** - Advanced wait conditions
  - **duration** - Wait specified milliseconds
  - **element** - Wait for element to exist in DOM
  - **visible** - Wait for element to be visible
  - **disappear** - Wait for element to disappear
  - **text** - Wait for text to appear on page
  - **url** - Wait for URL to match pattern
  - **networkIdle** - Wait for network activity to stop
  - **pageLoad** - Wait for page load complete

### Interaction
- **click** - Click element (with human-like mouse movement)
  - Parameters: selector, timeout

- **type** - Type text (with randomized timing)
  - Parameters: selector, text

- **mouse-move** - Move mouse / hover over element
  - **element mode** - Move to element center (with offsets)
  - **coordinates mode** - Move to specific x, y position
  - Parameters: mode, selector, x, y, humanLike, duration, offsetX, offsetY

### Browser Control
- **resize-browser** - Resize browser window
  - Parameters: width, height, resetPosition

### Data Management
- **set-data** - Store value in global data object
  - Parameters: key, value, type (string/number/boolean/json)

- **get-data** - Retrieve value from data object
  - Parameters: key, logValue

- **extract-text** - Extract text from page element
  - Parameters: selector, storeAs, attribute, trim

### Authentication & Verification
- **email-wait** - Wait for email via IMAP
  - Parameters: imapHost, email, password, filters (subject/from/body regex), timeout

- **sms-verification** - Extract SMS verification codes from email
  - Parameters: email credentials, code pattern, target input, auto-submit
  - Automatically fills verification code into input field

- **2fa-auth** - Generate TOTP 2FA codes
  - Parameters: mode (generate/create-new), secret, target input, auto-submit
  - Supports creating new secrets or generating codes from existing ones

## 🎨 Configuration Options

### Browser Size
Set in UI or via API:
```javascript
{
    browserWidth: 1920,
    browserHeight: 1080
}
```

### Visual Feedback
Enable/disable in UI or programmatically:
```javascript
{
    visualFeedback: true,
    visualFeedbackOptions: {
        showCursor: true,
        showClicks: true,
        showHighlights: true,
        showLabels: true
    }
}
```

### Mouse Movement
Configure in simulator:
```javascript
moveMouse(x, y, {
    humanLike: true,      // Bezier curves + jitter
    steps: 20,            // Smoothness (10-30)
    duration: 300,        // Total time (ms)
    easing: 'easeInOut'   // Acceleration
});
```

### Keyboard Timing
Configure in simulator:
```javascript
type(text, {
    humanLike: true,      // Randomize delays
    delay: 50,            // Base delay (ms)
    waitForEvent: false
});
```

## 🔧 API Endpoints

### Get Actions
```
GET /api/actions
```
Returns list of available actions with their models.

### Run Workflow
```
POST /api/run
Body: {
    workflow: { name, steps },
    visualFeedback: true/false,
    browserWidth: 1280,
    browserHeight: 720
}
```

### Visual Feedback Control
```
POST /api/visual-feedback
Body: {
    enable: true/false,
    options: { ... }
}
```

### Save Workflow
```
POST /api/workflows
Body: { name, steps }
```

### Get Workflows
```
GET /api/workflows
```

## 🛡️ Anti-Detection Features

### What Makes This Undetectable

✅ **Bezier curve mouse paths** (not straight lines)  
✅ **Random control points** per movement  
✅ **Micro-jitter** simulating hand shakiness  
✅ **Variable step timing** (no uniform patterns)  
✅ **Randomized keyboard delays** (no bot-like uniformity)  
✅ **Mouse movement before actions** (like real users)  
✅ **Natural acceleration curves**  

### What Bots Do (That This Avoids)

❌ Straight-line mouse movements  
❌ Uniform timing between actions  
❌ Instant clicks (no mouse movement)  
❌ Fixed delays (detectably uniform)  
❌ No cursor during automation  

## 📊 Example Workflow

```json
{
    "name": "login-example",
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
            "action": "set-data",
            "params": {
                "key": "username",
                "value": "demo_user",
                "type": "string"
            }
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
        }
    ]
}
```

## 🧪 Testing

### Test Feature Registration

```bash
cd cdp-automation
node test-features.js
```

Expected output:
```
✅ All expected actions registered!
✅ Human-like mouse movements: Implemented
✅ Randomized keyboard timing: Implemented
✅ Browser resize action: Implemented
✅ Global data object: Implemented
✅ Data manipulation actions: Implemented
🎉 All features ready for production use!
```

### Manual Testing

1. Start server: `node server.js`
2. Open: http://localhost:3001
3. Load: `realistic-demo-with-data.json`
4. Enable: "Visual Feedback"
5. Set browser size: 1920×1080
6. Click: "Run workflow"

Watch the magic happen! 🎩✨

## 🏗️ Architecture

### Core Components

**Server:** `server.js`
- Express server
- CDP integration
- Workflow execution
- Action orchestration

**Actions:** `actions/*.js`
- BaseAction class
- Action implementations
- Model-driven forms

**Frontend:** `public/`
- Control panel UI
- Workflow editor
- Visual feedback toggle

**Simulator:** `../src/input/simulator.js`
- Human-like movements
- Element interactions
- Visual overlay integration

### Flow

1. User creates workflow in UI
2. Server receives workflow JSON
3. Chrome launched with CDP debugging
4. Simulator initialized with target
5. Actions executed sequentially
6. Visual feedback shown (if enabled)
7. Results returned to UI

## 📁 Project Structure

```
cdp-automation/
├── actions/
│   ├── baseAction.js          # Base class
│   ├── clickAction.js         # Click element
│   ├── typeAction.js          # Type text
│   ├── navigateAction.js      # Navigate URL
│   ├── waitAction.js          # Wait/delay
│   ├── resizeBrowserAction.js # Resize window
│   ├── setDataAction.js       # Store data
│   ├── getDataAction.js       # Retrieve data
│   ├── extractTextAction.js   # Extract from page
│   └── registry.js            # Action registry
├── public/
│   ├── index.html            # Control panel UI
│   ├── app.js                # Frontend logic
│   └── demo.html             # Test page
├── workflows/
│   ├── demo-with-visual-feedback.json
│   └── realistic-demo-with-data.json
├── server.js                 # Express server
├── test-features.js          # Test script
└── package.json
```

## 🔮 Future Enhancements

- [ ] Off-target clicks with corrections
- [ ] Random mouse movements during waits
- [ ] Typos and backspace corrections
- [ ] Scroll jitter
- [ ] Variable acceleration per movement
- [ ] Context-aware speed
- [ ] Template variable interpolation ({{dataKey}})
- [ ] Conditional actions
- [ ] Data persistence
- [ ] Recording from browser

## 📝 License

MIT

## 🙏 Credits

Built with Chrome DevTools Protocol, Express, and lots of ☕

---

## 🎯 Summary

This automation framework is:
- ✅ **Undetectable** - Human-like behavior at every level
- ✅ **Powerful** - Full CDP control
- ✅ **Flexible** - Model-driven actions
- ✅ **Visual** - Real-time feedback overlay
- ✅ **Easy** - Control panel UI
- ✅ **Extensible** - Add custom actions easily

**Ready for production use!** 🚀
