import { useMemo } from "react";
import { qrMatrix, qrPath } from "../lib/qr.js";

/**
 * A QR as one SVG, black on white in either theme, so a camera reads it.
 * `data-url` is what it says, for whoever checks the drawing against it.
 * @param {{ url: string, label: string, testId: string, size?: number | string, radius?: string }} p
 */
export function QrCode({ url, label, testId, size = 176, radius = "12px" }) {
  const qr = useMemo(() => qrPath(qrMatrix(url)), [url]);
  return (
    <svg data-testid={testId} data-url={url} viewBox={`0 0 ${qr.size} ${qr.size}`} role="img" aria-label={label}
      shapeRendering="crispEdges" style={{ display: "block", width: typeof size === "number" ? `${size}px` : size, height: "auto", maxWidth: "100%", borderRadius: radius }}>
      <rect width={qr.size} height={qr.size} fill="#ffffff"/>
      <path d={qr.d} fill="#000000"/>
    </svg>
  );
}
