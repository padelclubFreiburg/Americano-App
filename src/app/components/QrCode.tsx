import { useEffect, useState } from "react";
import QRCode from "qrcode";

/** QR-Code als SVG (wird im Browser erzeugt, kein externer Dienst). */
export function QrCode({ value, label, size = 200 }: { value: string; label: string; size?: number }) {
  const [svg, setSvg] = useState<string>("");
  useEffect(() => {
    QRCode.toString(value, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#1f1f1f", light: "#ffffff" } })
      .then(setSvg)
      .catch(() => setSvg(""));
  }, [value]);
  return <div role="img" aria-label={label} style={{ width: size, height: size }} className="bg-white" dangerouslySetInnerHTML={{ __html: svg }} />;
}
