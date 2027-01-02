import { toolCopy as c } from "@/lib/free-tools-copy";

export function DesktopQRStrip({ compact = false }: { compact?: boolean }) {
  return (
    <div
      className={`desktop-qr-strip${compact ? " compact" : ""}`}
      aria-label={c.qrHeading}
    >
      <div className="desktop-qr-copy">
        <strong>{c.qrHeading}</strong>
        <span>{c.qrCaption}</span>
      </div>
      <div className="desktop-qr-codes">
        <figure className="desktop-qr-item">
          <img
            src="/assets/qr-app-store.svg"
            alt="Scan QR code to download ChillScript on the App Store"
            width={compact ? 64 : 76}
            height={compact ? 64 : 76}
            loading="lazy"
          />
          <figcaption>{c.appStoreLabel}</figcaption>
        </figure>
        <figure className="desktop-qr-item">
          <img
            src="/assets/qr-google-play.svg"
            alt="Scan QR code to download ChillScript on Google Play"
            width={compact ? 64 : 76}
            height={compact ? 64 : 76}
            loading="lazy"
          />
          <figcaption>{c.googlePlayLabel}</figcaption>
        </figure>
      </div>
    </div>
  );
}
