# Foggle SDK Setup Guide

## Overview

This runbook covers the initial setup and configuration of the Foggle SDK for web applications.

## Installation

Install the Foggle SDK via npm:

```bash
npm install @foggle/sdk
```

## Basic Configuration

Initialize Foggle with your project write key:

```typescript
import { Foggle } from "@foggle/sdk";

Foggle.init({
  writeKey: "fk_your_write_key",
  projectId: "your_project_id",
});
```

## Beacon Configuration

Configure the beacon sink for reliable telemetry delivery:

```typescript
Foggle.init({
  writeKey: "fk_your_write_key",
  projectId: "your_project_id",
  beaconSink: {
    endpoint: "https://ingest.foggle.turinglamarr.xyz/v1/beacon",
    batchSize: 10,
    flushInterval: 5000,
  },
});
```

## Core Web Vitals Tracking

Enable automatic Core Web Vitals collection:

```typescript
Foggle.init({
  writeKey: "fk_your_write_key",
  vitals: {
    enabled: true,
    sampleRate: 1.0,
    metrics: ["LCP", "INP", "CLS", "FCP", "TTFB"],
  },
});
```

## Route Tracking

Track route changes for SPA applications:

```typescript
Foggle.trackRoute("/checkout", {
  referrer: "/cart",
  userId: "user_123",
});
```

## Error Tracking

Capture and report errors:

```typescript
Foggle.captureError(error, {
  route: "/checkout",
  browser: navigator.userAgent,
  tags: ["payment", "critical"],
});
```

## Troubleshooting

### Beacon Drops

If beacons are being dropped, check:
1. CORS configuration on your backend
2. Content Security Policy headers
3. Network connectivity and firewall rules

### Missing Vitals

If vitals are not being reported:
1. Ensure the page has loaded completely
2. Check that the browser supports Performance Observer API
3. Verify the sample rate is not set to 0
