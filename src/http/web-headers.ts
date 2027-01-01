import { REDDIT_BOX_ORIGIN, X_BOX_ORIGIN } from "../core/contract/official-box.ts";

export const REPORTS_PATH = "/api/browser-reports";

const REPORTS_ENDPOINT = "default";

const UNUSED_FEATURES = [
  "accelerometer",
  "camera",
  "display-capture",
  "geolocation",
  "gyroscope",
  "hid",
  "idle-detection",
  "local-fonts",
  "magnetometer",
  "microphone",
  "midi",
  "payment",
  "screen-wake-lock",
  "serial",
  "usb",
  "xr-spatial-tracking",
];

const DOCUMENT_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'report-sample'",
  "style-src 'self'",
  "img-src 'self'",
  "font-src 'self'",
  "connect-src 'self'",
  "media-src 'none'",
  `frame-src 'self' ${X_BOX_ORIGIN} ${REDDIT_BOX_ORIGIN}`,
  "worker-src 'none'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "require-trusted-types-for 'script'",
  "trusted-types 'none'",
  `report-to ${REPORTS_ENDPOINT}`,
].join("; ");

const DIAGRAM_POLICY = [
  "sandbox allow-scripts",
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'self'",
].join("; ");

const PERMISSIONS_POLICY = UNUSED_FEATURES.map((feature) => `${feature}=()`).join(", ");

export const REVALIDATED_HEADERS = {
  "Cache-Control": "no-cache",
  "X-Content-Type-Options": "nosniff",
} as const;

export const HASHED_ASSET_HEADERS = {
  "Cache-Control": "public, max-age=31536000, immutable",
  "X-Content-Type-Options": "nosniff",
  "Cross-Origin-Resource-Policy": "same-origin",
} as const;

export const DOCUMENT_HEADERS = {
  ...REVALIDATED_HEADERS,
  "Content-Security-Policy": DOCUMENT_POLICY,
  "Reporting-Endpoints": `${REPORTS_ENDPOINT}="${REPORTS_PATH}"`,
  "Permissions-Policy": PERMISSIONS_POLICY,
  "Referrer-Policy": "same-origin",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-origin",
  "X-Frame-Options": "DENY",
} as const;

export const DIAGRAM_HEADERS = {
  ...REVALIDATED_HEADERS,
  "Content-Security-Policy": DIAGRAM_POLICY,
  "Permissions-Policy": PERMISSIONS_POLICY,
  "Referrer-Policy": "no-referrer",
  "Cross-Origin-Resource-Policy": "same-origin",
  "X-Frame-Options": "SAMEORIGIN",
} as const;

export const HTTPS_ONLY_HEADERS = {
  "Strict-Transport-Security": "max-age=31536000",
} as const;

export const SIGNED_OUT_HEADERS = {
  "Clear-Site-Data": '"cache"',
} as const;

export const NO_INDEX_HEADERS = {
  "X-Robots-Tag": "noindex, nofollow",
} as const;
