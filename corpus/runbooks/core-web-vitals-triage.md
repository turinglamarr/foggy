# Core Web Vitals p75 Triage Guide

## Overview

This runbook provides triage steps for Core Web Vitals regressions, focusing on p75 percentile metrics that affect user experience.

## INP (Interaction to Next Paint)

### Good/Needs Improvement/Poor Thresholds

- Good: <= 200ms
- Needs Improvement: 200ms to 500ms
- Poor: > 500ms

### INP Triage Steps

1. **Identify affected routes**: Filter telemetry by route to find pages with elevated INP.

2. **Check browser distribution**: Compare INP across browsers to identify browser-specific issues.

3. **Analyze interaction types**: Determine which interactions (clicks, key presses, taps) have high latency.

4. **Review long tasks**: Check for JavaScript tasks exceeding 50ms during interactions.

### Common INP Root Causes

1. **Large JavaScript bundles**: Blocking execution during interaction.
2. **Synchronous layout thrashing**: Reading layout properties after DOM modifications.
3. **Third-party script interference**: Analytics or tracking scripts delaying paint.
4. **Main thread contention**: Background work competing with user interactions.

### INP Mitigations

1. **Code split aggressively**: Lazy load non-critical JavaScript.
2. **Use `requestIdleCallback`**: Schedule non-urgent work during idle periods.
3. **Optimize event handlers**: Keep handlers under 50ms.
4. **Use web workers**: Offload heavy computation to worker threads.

## LCP (Largest Contentful Paint)

### Good/Needs Improvement/Poor Thresholds

- Good: <= 2.5s
- Needs Improvement: 2.5s to 4s
- Poor: > 4s

### LCP Triage Steps

1. **Identify the LCP element**: Determine which element is the LCP candidate.
2. **Check resource loading**: Review network waterfall for LCP resource.
3. **Analyze render blocking**: Identify CSS or JavaScript blocking first paint.

### Common LCP Root Causes

1. **Slow server response**: High TTFB delays LCP.
2. **Render-blocking resources**: CSS or synchronous JavaScript blocking paint.
3. **Large images without optimization**: Uncompressed or improperly sized images.
4. **Client-side rendering**: LCP element rendered via JavaScript after page load.

### LCP Mitigations

1. **Preload critical resources**: Use `<link rel="preload">` for LCP images.
2. **Inline critical CSS**: Reduce render-blocking CSS.
3. **Optimize images**: Use modern formats (WebP, AVIF) and proper sizing.
4. **Server-side render LCP content**: Ensure LCP element is in initial HTML.

## CLS (Cumulative Layout Shift)

### Good/Needs Improvement/Poor Thresholds

- Good: <= 0.1
- Needs Improvement: 0.1 to 0.25
- Poor: > 0.25

### CLS Triage Steps

1. **Identify shifting elements**: Review CLS attribution to find culprit elements.
2. **Check image dimensions**: Ensure images have explicit width/height.
3. **Review dynamic content**: Identify content inserted without reserved space.

### CLS Mitigations

1. **Set explicit dimensions**: Always specify width and height for images and iframes.
2. **Reserve space for dynamic content**: Use skeleton loaders or min-height.
3. **Avoid inserting content above existing content**: Append at bottom or use transforms.

## Browser-Specific Considerations

Different browsers report vitals differently. Safari, Chrome, and Firefox each have their own Performance Observer implementations. Always segment your analysis by browser to identify platform-specific issues.
