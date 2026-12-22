# Safari WebKit Checkout Failure Patterns

## Overview

Safari and WebKit browsers have unique behaviors that can cause checkout failures. This runbook documents common failure patterns and mitigations.

## SafariPaymentSheetTimeout Error

### Symptoms

- Error code: `SafariPaymentSheetTimeout`
- Elevated error rates on `/checkout` for Safari users
- Payment sheet fails to render or times out
- Higher INP values during payment processing

### Root Causes

1. **WebKit Payment Request API differences**: Safari implements the Payment Request API differently than Chrome, with stricter timeout handling.

2. **Main thread blocking**: JavaScript execution that blocks the main thread prevents the payment sheet from rendering in time.

3. **Race conditions in form validation**: Synchronous validation on the checkout form can delay payment sheet initialization.

### Diagnostic Steps

1. Check error logs for `SafariPaymentSheetTimeout` patterns
2. Compare error rates between Safari and Chrome on `/checkout`
3. Review INP metrics for Safari on the checkout page
4. Analyze main thread blocking time in Safari dev tools

### Mitigations

1. **Defer non-critical JavaScript**: Move analytics and tracking to `requestIdleCallback` or after payment completion.

2. **Async form validation**: Use debounced, non-blocking validation.

3. **Increase payment sheet timeout**: Configure longer timeouts for Safari:

```typescript
const paymentRequest = new PaymentRequest(methods, details, {
  requestPayerName: true,
});

if (isSafari()) {
  paymentRequest.timeout = 30000;
}
```

4. **Fallback payment flow**: Implement a non-Payment Request API fallback for Safari users experiencing repeated failures.

## Safari INP Regressions

### Symptoms

- INP p75 above 200ms on Safari
- User interactions feel sluggish
- Checkout button clicks have delayed response

### Root Causes

1. **WebKit JavaScript engine differences**: Safari JIT behaves differently under load.

2. **CSS paint blocking**: Complex CSS animations can block interaction handlers in WebKit.

3. **Third-party script interference**: Payment provider scripts may have Safari-specific performance issues.

### Mitigations

1. **Optimize interaction handlers**: Ensure click handlers complete within 50ms.

2. **Use CSS containment**: Apply `contain: layout` to complex UI sections.

3. **Profile with Safari Web Inspector**: Identify long tasks specific to Safari.

## WebKit-Specific Cookie Handling

Safari has stricter cookie policies that can affect checkout sessions. Ensure your session management handles ITP (Intelligent Tracking Prevention) correctly.
