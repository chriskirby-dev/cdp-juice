/**
 * Visual Overlay - Injects visual feedback into page for automation monitoring
 * Shows mouse cursor, clicks, highlights, and action indicators in real-time
 */

export default class VisualOverlay {
    constructor(target) {
        this.target = target;
        this.enabled = false;
        this.scriptIdentifier = null;
        this.options = {
            showCursor: true,
            showClicks: true,
            showHighlights: true,
            showLabels: true,
            cursorColor: "#FF0066",
            clickColor: "#00FF88",
            highlightColor: "#FFD700"
        };
    }

    /**
     * Generate the overlay injection script
     */
    generateOverlayScript() {
        return `
        (function() {
            console.log('[CDP Overlay] Script executing, readyState:', document.readyState);
            
            if (window.__CDP_OVERLAY__) {
                console.log('[CDP Overlay] Already initialized, skipping');
                return 'already_initialized';
            }
            
            const opts = ${JSON.stringify(this.options)};
            
            function init() {
                // Double-check document.body exists before proceeding
                if (!document.body) {
                    console.error('[CDP Overlay] ERROR: document.body is null, waiting...');
                    return false;
                }
                
                console.log('[CDP Overlay] document.body exists, initializing...');
                window.__CDP_OVERLAY__ = true;
                
                // Create overlay container
                const overlay = document.createElement('div');
                overlay.id = '__cdp_overlay__';
                overlay.style.cssText = \`
                    position: fixed !important;
                    top: 0 !important;
                    left: 0 !important;
                    width: 100vw !important;
                    height: 100vh !important;
                    pointer-events: none !important;
                    z-index: 2147483647 !important;
                    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif !important;
                    display: block !important;
                    opacity: 1 !important;
                \`;
                
                document.body.appendChild(overlay);
                console.log('[CDP Overlay] Overlay container created and appended to body');
                console.log('[CDP Overlay] Overlay z-index:', overlay.style.zIndex);
                console.log('[CDP Overlay] Overlay display:', overlay.style.display);
            
            // Create cursor element
            let cursor = null;
            if (opts.showCursor) {
                cursor = document.createElement('div');
                cursor.id = '__cdp_cursor__';
                cursor.style.cssText = \`
                    position: absolute !important;
                    width: 20px !important;
                    height: 20px !important;
                    border: 2px solid \${opts.cursorColor} !important;
                    border-radius: 50% !important;
                    transform: translate(-50%, -50%) !important;
                    box-shadow: 0 0 8px rgba(255, 0, 102, 0.5) !important;
                    pointer-events: none !important;
                    z-index: 999999 !important;
                    display: block !important;
                    opacity: 1 !important;
                \`;
                overlay.appendChild(cursor);
                console.log('[CDP Overlay] Cursor element created and appended to overlay');
            }
            
            // Click ripple effect
            function showClick(x, y) {
                if (!opts.showClicks) return;
                
                const ripple = document.createElement('div');
                ripple.style.cssText = \`
                    position: absolute;
                    left: \${x}px;
                    top: \${y}px;
                    width: 10px;
                    height: 10px;
                    border: 3px solid \${opts.clickColor};
                    border-radius: 50%;
                    transform: translate(-50%, -50%);
                    animation: cdp-click-ripple 0.6s ease-out;
                    pointer-events: none;
                \`;
                overlay.appendChild(ripple);
                
                setTimeout(() => ripple.remove(), 600);
            }
            
            // Highlight element
            function highlightElement(selector, label) {
                if (!opts.showHighlights) return;
                
                try {
                    const el = typeof selector === 'string' 
                        ? document.querySelector(selector) 
                        : selector;
                    if (!el) return;
                    
                    const rect = el.getBoundingClientRect();
                    const highlight = document.createElement('div');
                    highlight.className = '__cdp_highlight__';
                    highlight.style.cssText = \`
                        position: absolute;
                        left: \${rect.left}px;
                        top: \${rect.top}px;
                        width: \${rect.width}px;
                        height: \${rect.height}px;
                        border: 2px solid \${opts.highlightColor};
                        background: rgba(255, 215, 0, 0.1);
                        box-shadow: 0 0 12px rgba(255, 215, 0, 0.6);
                        pointer-events: none;
                        animation: cdp-highlight-pulse 1s ease-in-out;
                    \`;
                    
                    if (label && opts.showLabels) {
                        const labelEl = document.createElement('div');
                        labelEl.style.cssText = \`
                            position: absolute;
                            top: -28px;
                            left: 0;
                            padding: 4px 8px;
                            background: rgba(0, 0, 0, 0.85);
                            color: white;
                            font-size: 12px;
                            border-radius: 4px;
                            white-space: nowrap;
                            max-width: 200px;
                            overflow: hidden;
                            text-overflow: ellipsis;
                        \`;
                        labelEl.textContent = label;
                        highlight.appendChild(labelEl);
                    }
                    
                    overlay.appendChild(highlight);
                    setTimeout(() => highlight.remove(), 1000);
                } catch (e) {
                    console.warn('[CDP Overlay] Highlight error:', e);
                }
            }
            
            // Action label (floating text)
            function showAction(text, duration = 2000) {
                const action = document.createElement('div');
                action.style.cssText = \`
                    position: fixed;
                    top: 20px;
                    left: 50%;
                    transform: translateX(-50%);
                    padding: 12px 24px;
                    background: rgba(0, 0, 0, 0.9);
                    color: white;
                    font-size: 14px;
                    font-weight: 500;
                    border-radius: 8px;
                    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
                    animation: cdp-action-fade 0.3s ease-out;
                    z-index: 2147483647;
                \`;
                action.textContent = text;
                overlay.appendChild(action);
                
                setTimeout(() => {
                    action.style.animation = 'cdp-action-fade 0.3s ease-out reverse';
                    setTimeout(() => action.remove(), 300);
                }, duration);
            }
            
            // Inject CSS animations
            const style = document.createElement('style');
            style.textContent = \`
                @keyframes cdp-click-ripple {
                    0% { width: 10px; height: 10px; opacity: 1; }
                    100% { width: 50px; height: 50px; opacity: 0; }
                }
                @keyframes cdp-highlight-pulse {
                    0%, 100% { opacity: 0.8; }
                    50% { opacity: 1; }
                }
                @keyframes cdp-action-fade {
                    from { opacity: 0; transform: translateX(-50%) translateY(-10px); }
                    to { opacity: 1; transform: translateX(-50%) translateY(0); }
                }
            \`;
            document.head.appendChild(style);
            
                // Expose API
                window.__CDP_OVERLAY_API__ = {
                    moveCursor: (x, y) => {
                        if (cursor) {
                            cursor.style.left = x + 'px';
                            cursor.style.top = y + 'px';
                        }
                    },
                    showClick,
                    highlightElement,
                    showAction,
                    hide: () => { overlay.style.display = 'none'; },
                    show: () => { overlay.style.display = 'block'; },
                    remove: () => { 
                        overlay.remove(); 
                        style.remove();
                        delete window.__CDP_OVERLAY__;
                        delete window.__CDP_OVERLAY_API__;
                    }
                };
                
                console.log('[CDP Overlay] Initialized successfully');
                return true;
            }
            
            // Wait for DOM to be ready before initializing
            if (document.readyState === 'loading') {
                console.log('[CDP Overlay] DOM still loading, waiting for DOMContentLoaded...');
                document.addEventListener('DOMContentLoaded', function() {
                    console.log('[CDP Overlay] DOMContentLoaded fired');
                    init();
                });
                return 'waiting_for_dom';
            } else {
                console.log('[CDP Overlay] DOM ready, initializing immediately');
                return init() ? 'success' : 'body_not_ready';
            }
        })();
        `;
    }

    /**
     * Initialize and inject overlay into page
     * Uses Page.addScriptToEvaluateOnNewDocument for automatic re-injection on navigation
     */
    async initialize(options = {}) {
        this.options = { ...this.options, ...options };

        console.log("[Visual Overlay] Starting initialization with options:", this.options);

        const overlayScript = this.generateOverlayScript();

        try {
            // First, add script to evaluate on new documents (auto-inject on navigation)
            const { identifier } = await this.target.send("Page.addScriptToEvaluateOnNewDocument", {
                source: overlayScript
            });

            this.scriptIdentifier = identifier;
            console.log(
                "[Visual Overlay] Added preload script (ID:",
                identifier,
                ") for automatic injection on all navigations"
            );

            // Also inject into current page immediately
            const result = await this.target.eval(overlayScript);
            console.log("[Visual Overlay] Script injected into current page, result:", result);

            // Verify the overlay was created
            await this.wait(200);
            const verifyScript = `
                (function() {
                    const overlay = document.getElementById('__cdp_overlay__');
                    const cursor = document.getElementById('__cdp_cursor__');
                    return {
                        overlayExists: !!overlay,
                        overlayVisible: overlay ? overlay.style.display !== 'none' : false,
                        cursorExists: !!cursor,
                        overlayParent: overlay ? overlay.parentElement?.tagName : null,
                        bodyExists: !!document.body
                    };
                })()
            `;
            const verification = await this.target.eval(verifyScript);
            console.log("[Visual Overlay] Verification:", verification);

            // target.eval() returns the value directly, not wrapped in result.value
            if (verification) {
                if (!verification.overlayExists) {
                    console.error("[Visual Overlay] ERROR: Overlay element was not created!");
                } else if (!verification.overlayVisible) {
                    console.error("[Visual Overlay] ERROR: Overlay exists but is hidden!");
                } else {
                    console.log("[Visual Overlay] ✓ Overlay is visible and ready");
                }
            }

            this.enabled = true;
            console.log("[Visual Overlay] Initialization complete");
        } catch (err) {
            console.error("[Visual Overlay] Failed to inject:", err);
            throw err;
        }
    }

    /**
     * Wait helper
     */
    async wait(ms) {
        return new Promise((resolve) => setTimeout(resolve, ms));
    }

    /**
     * Update cursor position
     */
    async moveCursor(x, y) {
        if (!this.enabled) return;
        await this.target.eval(`
            if (window.__CDP_OVERLAY_API__) {
                window.__CDP_OVERLAY_API__.moveCursor(${x}, ${y});
            }
        `);
    }

    /**
     * Show click ripple effect
     */
    async showClick(x, y) {
        if (!this.enabled) return;
        await this.target.eval(`
            if (window.__CDP_OVERLAY_API__) {
                window.__CDP_OVERLAY_API__.showClick(${x}, ${y});
            }
        `);
    }

    /**
     * Highlight an element
     */
    async highlightElement(selector, label = "") {
        if (!this.enabled) return;
        await this.target.eval(`
            if (window.__CDP_OVERLAY_API__) {
                window.__CDP_OVERLAY_API__.highlightElement(${JSON.stringify(selector)}, ${JSON.stringify(label)});
            }
        `);
    }

    /**
     * Show action label
     */
    async showAction(text, duration = 2000) {
        if (!this.enabled) return;
        await this.target.eval(`
            if (window.__CDP_OVERLAY_API__) {
                window.__CDP_OVERLAY_API__.showAction(${JSON.stringify(text)}, ${duration});
            }
        `);
    }

    /**
     * Hide overlay (keep it in DOM)
     */
    async hide() {
        if (!this.enabled) return;
        await this.target.eval(`
            if (window.__CDP_OVERLAY_API__) {
                window.__CDP_OVERLAY_API__.hide();
            }
        `);
    }

    /**
     * Show overlay
     */
    async show() {
        if (!this.enabled) return;
        await this.target.eval(`
            if (window.__CDP_OVERLAY_API__) {
                window.__CDP_OVERLAY_API__.show();
            }
        `);
    }

    /**
     * Remove overlay completely
     */
    async remove() {
        if (!this.enabled) return;
        await this.target.eval(`
            if (window.__CDP_OVERLAY_API__) {
                window.__CDP_OVERLAY_API__.remove();
            }
        `);
        this.enabled = false;
        console.log("[Visual Overlay] Removed from page");
    }

    /**
     * Update options dynamically
     */
    async updateOptions(options) {
        this.options = { ...this.options, ...options };
        // Re-inject with new options
        if (this.enabled) {
            await this.remove();
            await this.initialize(this.options);
        }
    }
}
