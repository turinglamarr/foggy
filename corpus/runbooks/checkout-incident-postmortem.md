# Checkout Incident Postmortem Template

## Overview

This runbook provides a template and reference for checkout-related incident analysis. Use this as a guide when investigating checkout failures and performance regressions.

## Incident Classification

### Severity Levels

- **P0 Critical**: Complete checkout failure affecting >10% of users
- **P1 High**: Partial checkout failure or >50% conversion drop
- **P2 Medium**: Performance degradation or minor conversion impact
- **P3 Low**: Isolated issues affecting <1% of users

### Common Checkout Incident Categories

1. **Payment processing failures**: Gateway timeouts, authentication errors
2. **Performance regressions**: INP/LCP spikes affecting conversion
3. **Browser-specific bugs**: Safari, Firefox, or mobile-specific issues
4. **Third-party script failures**: Payment provider or analytics outages

## Incident Response Steps

### 1. Detect and Alert

- Monitor error rate spikes on `/checkout`
- Track conversion rate drops >5%
- Alert on INP p75 >200ms

### 2. Triage

- Identify affected browser/device segment
- Determine error code distribution
- Check for recent deployments

### 3. Mitigate

- Roll back recent changes if applicable
- Enable feature flags for fallback flows
- Increase server capacity if needed

### 4. Resolve

- Deploy targeted fix
- Verify metrics return to baseline
- Monitor for recurrence

## Post-Incident Analysis

### Required Data Points

1. **Timeline**: First detection to resolution
2. **Impact**: Users affected, revenue impact
3. **Root cause**: Technical cause and contributing factors
4. **Detection gap**: Time from incident start to detection

### Contributing Factors Checklist

- [ ] Recent code deployment
- [ ] Third-party service change
- [ ] Traffic spike
- [ ] Browser update
- [ ] Infrastructure change
- [ ] Configuration drift

## Prevention Measures

### Recommended Safeguards

1. **Canary deployments**: Roll out changes to 1% of traffic first
2. **Feature flags**: Enable quick rollback without deployment
3. **Synthetic monitoring**: Catch issues before users do
4. **Load testing**: Validate performance under peak load

### Checkout-Specific Monitoring

```typescript
const checkoutMetrics = {
  errorRate: {
    threshold: 0.05,
    alert: "PagerDuty",
  },
  conversionRate: {
    threshold: -0.1,
    alert: "Slack",
  },
  inpP75: {
    threshold: 200,
    alert: "PagerDuty",
  },
};
```

## Historical Incidents Reference

### Safari Payment Sheet Timeout (Jan 2024)

- **Impact**: 12% error rate on Safari checkout
- **Root cause**: WebKit API timeout handling
- **Resolution**: Increased timeout, added fallback flow

### CORS Beacon Drop (Dec 2023)

- **Impact**: 30% telemetry data loss
- **Root cause**: Missing CORS headers after CDN migration
- **Resolution**: Updated CORS configuration

### INP Regression (Nov 2023)

- **Impact**: INP p75 increased from 180ms to 450ms
- **Root cause**: Third-party script blocking main thread
- **Resolution**: Deferred script loading to requestIdleCallback
