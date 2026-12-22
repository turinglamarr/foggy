# CORS and BeaconSink Drops Guide

## Overview

This runbook addresses common issues with CORS configuration and beacon telemetry drops that can cause data loss in Foggle monitoring.

## CORSBeaconDropped Error

### Symptoms

- Error code: `CORSBeaconDropped`
- Missing or incomplete telemetry data
- Gaps in metric collection
- Browser console shows CORS errors

### Root Causes

1. **Missing CORS headers**: The beacon endpoint lacks proper Access-Control headers.

2. **Preflight failures**: OPTIONS requests are blocked or misconfigured.

3. **Mixed content blocking**: Attempting to send beacons to HTTP from HTTPS pages.

4. **CSP violations**: Content Security Policy blocks the beacon domain.

### Diagnostic Steps

1. Check browser console for CORS errors.
2. Verify OPTIONS response includes proper headers.
3. Review Content-Security-Policy headers.
4. Test beacon endpoint directly with curl.

### Required CORS Headers

```
Access-Control-Allow-Origin: https://your-app.com
Access-Control-Allow-Methods: POST, OPTIONS
Access-Control-Allow-Headers: Content-Type, X-Foggle-WriteKey
Access-Control-Max-Age: 86400
```

### Mitigations

1. **Configure CORS properly**: Ensure your beacon endpoint returns correct headers.

```typescript
app.options("/v1/beacon", (req, res) => {
  res.set("Access-Control-Allow-Origin", req.get("Origin"));
  res.set("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.set("Access-Control-Allow-Headers", "Content-Type, X-Foggle-WriteKey");
  res.set("Access-Control-Max-Age", "86400");
  res.sendStatus(204);
});
```

2. **Update CSP**: Add beacon domain to connect-src directive.

```
Content-Security-Policy: connect-src 'self' https://ingest.foggle.turinglamarr.xyz
```

3. **Use HTTPS everywhere**: Ensure beacon endpoint uses HTTPS.

4. **Implement retry logic**: Configure the SDK to retry failed beacons.

## Beacon Queue Overflow

### Symptoms

- Beacons dropped during high traffic
- Memory pressure in browser
- Telemetry gaps during peak usage

### Mitigations

1. **Increase batch size**: Send fewer, larger batches.
2. **Reduce sample rate**: Lower sample rate during traffic spikes.
3. **Implement backpressure**: Drop oldest beacons when queue is full.

## Firefox-Specific Beacon Issues

Firefox handles `navigator.sendBeacon` differently on page unload. Use the following pattern:

```typescript
window.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") {
    Foggle.flush({ useBeacon: true });
  }
});
```

## Network Reliability

For unreliable networks, implement exponential backoff:

```typescript
const retryWithBackoff = async (fn, maxRetries = 3) => {
  for (let i = 0; i < maxRetries; i++) {
    try {
      return await fn();
    } catch (err) {
      if (i === maxRetries - 1) throw err;
      await new Promise((r) => setTimeout(r, Math.pow(2, i) * 1000));
    }
  }
};
```
