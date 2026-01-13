/**
 * Creates a Proxy for CDP domains that enables a domain on first access.
 * Usage: const domains = createDomains(ws); await domains.Page; // auto-enables if needed
 * @param {object} ws - The WebSocket or CDP client with .enable(domain) and .domains cache
 * @returns {Proxy} Proxy object for domains
 */
export function createDomains(ws) {
    // Cache for enabled domain objects
    const domainCache = {};

    return new Proxy(domainCache, {
        get(target, domain) {
            // Only handle string property access
            if (typeof domain !== "string" || domain === "then") return undefined;
            // If already enabled, return cached domain object
            if (target[domain]) return target[domain];
            // Enable the domain and cache the promise
            // Assume ws.enable(domain) returns a Promise that resolves to the domain object
            target[domain] = ws.enable(domain).then(() => ws.enabledDomains.get(domain));
            return target[domain];
        }
    });
}
