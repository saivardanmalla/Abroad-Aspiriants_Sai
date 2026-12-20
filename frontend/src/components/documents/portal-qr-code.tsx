import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { portalUrl } from "@/lib/documents";
import { qrSvgDataUri } from "@/lib/qr";

export function PortalQRCode({ token, size = 180 }: { token: string; size?: number }) {
  const url = portalUrl(token);
  const src = qrSvgDataUri(url, size);

  function downloadPng() {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      const scale = 2;
      canvas.width = size * scale;
      canvas.height = size * scale;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const a = document.createElement("a");
      a.href = canvas.toDataURL("image/png");
      a.download = `student-portal-qr-${token.slice(0, 8)}.png`;
      a.click();
    };
    img.src = src;
  }

  return (
    <div className="flex flex-col items-center gap-3 rounded-xl border bg-card p-5 text-center">
      <img
        src={src}
        alt="QR code for the student document portal"
        width={size}
        height={size}
        className="rounded-md bg-white p-2"
      />
      <p className="text-sm text-muted-foreground">Scan to open the student document portal.</p>
      <Button type="button" variant="outline" size="sm" onClick={downloadPng}>
        <Download className="mr-1.5 size-3.5" />
        Download QR (PNG)
      </Button>
    </div>
  );
}
