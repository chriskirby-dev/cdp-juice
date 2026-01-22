/**
 * Native Overlay - Pure Windows API overlay using Koffi (no script injection)
 * Creates a transparent, click-through window over Chrome for visual feedback
 */

const koffi = require("koffi");

// Load Windows DLLs
const user32 = koffi.load("user32.dll");
const gdi32 = koffi.load("gdi32.dll");
const kernel32 = koffi.load("kernel32.dll");

// Window styles
const WS_POPUP = 0x80000000;
const WS_VISIBLE = 0x10000000;
const WS_EX_LAYERED = 0x00080000;
const WS_EX_TRANSPARENT = 0x00000020;
const WS_EX_TOPMOST = 0x00000008;
const WS_EX_TOOLWINDOW = 0x00000080;
const WS_EX_NOACTIVATE = 0x08000000;

const LWA_ALPHA = 0x00000002;
const LWA_COLORKEY = 0x00000001;

const SWP_NOMOVE = 0x0002;
const SWP_NOSIZE = 0x0001;
const SWP_NOZORDER = 0x0004;
const SWP_NOACTIVATE = 0x0010;
const SWP_SHOWWINDOW = 0x0040;

const HWND_TOPMOST = -1;

// GDI constants
const PS_SOLID = 0;
const PS_DASH = 1;
const TRANSPARENT = 1;

// Define Windows structures
const WNDCLASSEX = koffi.struct("WNDCLASSEX", {
    cbSize: "uint",
    style: "uint",
    lpfnWndProc: "void*",
    cbClsExtra: "int",
    cbWndExtra: "int",
    hInstance: "void*",
    hIcon: "void*",
    hCursor: "void*",
    hbrBackground: "void*",
    lpszMenuName: "void*",
    lpszClassName: "void*",
    hIconSm: "void*"
});

const RECT = koffi.struct("RECT", {
    left: "long",
    top: "long",
    right: "long",
    bottom: "long"
});

// Define Win32 API functions
const GetModuleHandleW = user32.func("GetModuleHandleW", "void*", ["void*"]);
const RegisterClassExW = user32.func("RegisterClassExW", "ushort", [koffi.pointer(WNDCLASSEX)]);
const CreateWindowExW = user32.func("CreateWindowExW", "void*", [
    "ulong",
    "void*",
    "void*",
    "ulong",
    "int",
    "int",
    "int",
    "int",
    "void*",
    "void*",
    "void*",
    "void*"
]);
const ShowWindow = user32.func("ShowWindow", "bool", ["void*", "int"]);
const UpdateWindow = user32.func("UpdateWindow", "bool", ["void*"]);
const SetWindowLongPtrW = user32.func("SetWindowLongPtrW", "long", ["void*", "int", "long"]);
const GetWindowLongPtrW = user32.func("GetWindowLongPtrW", "long", ["void*", "int"]);
const SetLayeredWindowAttributes = user32.func("SetLayeredWindowAttributes", "bool", [
    "void*",
    "ulong",
    "uchar",
    "ulong"
]);
const SetWindowPos = user32.func("SetWindowPos", "bool", ["void*", "void*", "int", "int", "int", "int", "uint"]);
const DestroyWindow = user32.func("DestroyWindow", "bool", ["void*"]);
const GetDC = user32.func("GetDC", "void*", ["void*"]);
const ReleaseDC = user32.func("ReleaseDC", "int", ["void*", "void*"]);

const CreatePen = gdi32.func("CreatePen", "void*", ["int", "int", "ulong"]);
const CreateSolidBrush = gdi32.func("CreateSolidBrush", "void*", ["ulong"]);
const SelectObject = gdi32.func("SelectObject", "void*", ["void*", "void*"]);
const DeleteObject = gdi32.func("DeleteObject", "bool", ["void*"]);
const Ellipse = gdi32.func("Ellipse", "bool", ["void*", "int", "int", "int", "int"]);
const Rectangle = gdi32.func("Rectangle", "bool", ["void*", "int", "int", "int", "int"]);
const MoveToEx = gdi32.func("MoveToEx", "bool", ["void*", "int", "int", "void*"]);
const LineTo = gdi32.func("LineTo", "bool", ["void*", "int", "int"]);
const SetBkMode = gdi32.func("SetBkMode", "int", ["void*", "int"]);
const SetTextColor = gdi32.func("SetTextColor", "ulong", ["void*", "ulong"]);
const TextOutW = gdi32.func("TextOutW", "bool", ["void*", "int", "int", "void*", "int"]);

// Simple window procedure (handles no messages, just exists)
const DefWindowProcW = user32.func("DefWindowProcW", "long", ["void*", "uint", "ulong", "long"]);
const windowProc = koffi.register(DefWindowProcW, koffi.pointer("void"));

class NativeOverlay {
    constructor(cdpConnection) {
        this.cdp = cdpConnection;
        this.hwnd = null;
        this.hdc = null;
        this.bounds = { x: 0, y: 0, width: 1280, height: 720 };
        this.elements = [];
        this.cursorPos = { x: 0, y: 0 };

        this.options = {
            showCursor: true,
            showClicks: true,
            showHighlights: true,
            cursorColor: 0x6600ff, // BGR format (Red in RGB = Blue in BGR)
            clickColor: 0x88ff00, // BGR format
            highlightColor: 0x00d7ff // BGR format
        };
    }

    /**
     * Initialize native overlay window
     */
    async initialize(options = {}) {
        this.options = { ...this.options, ...options };

        try {
            // Get Chrome window bounds via CDP
            await this.updateBounds();

            // Create overlay window
            this.createWindow();

            console.log("[Native Overlay] Initialized native Windows overlay (no script injection)");
            return true;
        } catch (error) {
            console.error("[Native Overlay] Failed to initialize:", error);
            return false;
        }
    }

    /**
     * Get Chrome window bounds via CDP
     */
    async updateBounds() {
        try {
            if (!this.cdp) return;

            // Get window bounds from CDP
            const result = await this.cdp.send("Browser.getWindowBounds", {
                windowId: 1 // Main window
            });

            if (result && result.bounds) {
                this.bounds = {
                    x: result.bounds.left || 0,
                    y: result.bounds.top || 0,
                    width: result.bounds.width || 1280,
                    height: result.bounds.height || 720
                };
            }
        } catch (error) {
            console.warn("[Native Overlay] Could not get window bounds:", error.message);
        }
    }

    /**
     * Create native Windows overlay window
     */
    createWindow() {
        const hInstance = GetModuleHandleW(null);
        const className = Buffer.from("CDPOverlayClass\0", "utf16le");

        // Register window class
        const wndClass = {
            cbSize: koffi.sizeof(WNDCLASSEX),
            style: 0,
            lpfnWndProc: windowProc,
            cbClsExtra: 0,
            cbWndExtra: 0,
            hInstance: hInstance,
            hIcon: null,
            hCursor: null,
            hbrBackground: null,
            lpszMenuName: null,
            lpszClassName: koffi.decode(className, "void*"),
            hIconSm: null
        };

        RegisterClassExW(koffi.as(wndClass, koffi.pointer(WNDCLASSEX)));

        // Create window
        const windowName = Buffer.from("CDP Overlay\0", "utf16le");

        this.hwnd = CreateWindowExW(
            WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE,
            koffi.decode(className, "void*"),
            koffi.decode(windowName, "void*"),
            WS_POPUP | WS_VISIBLE,
            this.bounds.x,
            this.bounds.y,
            this.bounds.width,
            this.bounds.height,
            null,
            null,
            hInstance,
            null
        );

        if (!this.hwnd) {
            throw new Error("Failed to create overlay window");
        }

        // Make window transparent with color key (magenta = transparent)
        SetLayeredWindowAttributes(this.hwnd, 0xff00ff, 0, LWA_COLORKEY);

        // Keep window topmost
        SetWindowPos(
            this.hwnd,
            koffi.as(HWND_TOPMOST, "void*"),
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW
        );

        // Show window
        ShowWindow(this.hwnd, 5); // SW_SHOW
        UpdateWindow(this.hwnd);

        // Get device context for drawing
        this.hdc = GetDC(this.hwnd);

        console.log("[Native Overlay] Window created at", this.bounds);
    }

    /**
     * Update cursor position
     */
    moveCursor(x, y) {
        this.cursorPos = { x, y };
        this.redraw();
    }

    /**
     * Show click ripple effect
     */
    showClick(x, y) {
        if (!this.options.showClicks) return;

        // Add click element with timestamp for animation
        this.elements.push({
            type: "click",
            x,
            y,
            radius: 10,
            timestamp: Date.now()
        });

        this.redraw();

        // Remove after animation
        setTimeout(() => {
            this.elements = this.elements.filter(
                (e) => e.type !== "click" || e.timestamp !== this.elements[0].timestamp
            );
            this.redraw();
        }, 600);
    }

    /**
     * Highlight element at position
     */
    highlightElement(x, y, width, height, label) {
        if (!this.options.showHighlights) return;

        this.elements.push({
            type: "highlight",
            x,
            y,
            width,
            height,
            label,
            id: Date.now()
        });

        this.redraw();
    }

    /**
     * Remove highlight
     */
    removeHighlight(id) {
        this.elements = this.elements.filter((e) => e.id !== id);
        this.redraw();
    }

    /**
     * Clear all elements
     */
    clear() {
        this.elements = [];
        this.redraw();
    }

    /**
     * Redraw overlay
     */
    redraw() {
        if (!this.hdc) return;

        try {
            // Fill with transparent color (magenta)
            const brush = CreateSolidBrush(0xff00ff);
            SelectObject(this.hdc, brush);
            Rectangle(this.hdc, 0, 0, this.bounds.width, this.bounds.height);
            DeleteObject(brush);

            // Draw cursor
            if (this.options.showCursor && this.cursorPos.x > 0) {
                const pen = CreatePen(PS_SOLID, 2, this.options.cursorColor);
                SelectObject(this.hdc, pen);
                SetBkMode(this.hdc, TRANSPARENT);

                const cx = this.cursorPos.x - this.bounds.x;
                const cy = this.cursorPos.y - this.bounds.y;

                Ellipse(this.hdc, cx - 10, cy - 10, cx + 10, cy + 10);
                DeleteObject(pen);
            }

            // Draw elements
            for (const elem of this.elements) {
                if (elem.type === "click") {
                    const age = Date.now() - elem.timestamp;
                    const progress = Math.min(age / 600, 1);
                    const radius = 10 + progress * 20;

                    const pen = CreatePen(PS_SOLID, 3, this.options.clickColor);
                    SelectObject(this.hdc, pen);

                    const cx = elem.x - this.bounds.x;
                    const cy = elem.y - this.bounds.y;
                    Ellipse(this.hdc, cx - radius, cy - radius, cx + radius, cy + radius);
                    DeleteObject(pen);
                } else if (elem.type === "highlight") {
                    const pen = CreatePen(PS_SOLID, 2, this.options.highlightColor);
                    SelectObject(this.hdc, pen);
                    SetBkMode(this.hdc, TRANSPARENT);

                    const x = elem.x - this.bounds.x;
                    const y = elem.y - this.bounds.y;
                    Rectangle(this.hdc, x, y, x + elem.width, y + elem.height);

                    if (elem.label) {
                        SetTextColor(this.hdc, this.options.highlightColor);
                        const labelBuf = Buffer.from(elem.label + "\0", "utf16le");
                        TextOutW(this.hdc, x + 5, y - 20, koffi.decode(labelBuf, "void*"), elem.label.length);
                    }

                    DeleteObject(pen);
                }
            }
        } catch (error) {
            console.error("[Native Overlay] Draw error:", error);
        }
    }

    /**
     * Update window position to follow Chrome
     */
    async updatePosition() {
        await this.updateBounds();

        if (this.hwnd) {
            SetWindowPos(
                this.hwnd,
                koffi.as(HWND_TOPMOST, "void*"),
                this.bounds.x,
                this.bounds.y,
                this.bounds.width,
                this.bounds.height,
                SWP_NOACTIVATE | SWP_SHOWWINDOW
            );
            this.redraw();
        }
    }

    /**
     * Clean up overlay window
     */
    async destroy() {
        if (this.hdc) {
            ReleaseDC(this.hwnd, this.hdc);
            this.hdc = null;
        }

        if (this.hwnd) {
            DestroyWindow(this.hwnd);
            this.hwnd = null;
        }

        console.log("[Native Overlay] Destroyed");
    }
}

export default NativeOverlay;
