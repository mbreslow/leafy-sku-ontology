import React, { useEffect, useState } from "react";
import { ImageOff } from "lucide-react";

export function SkuImage({ imageLinks, name, size = "thumb" }) {
  const src = Array.isArray(imageLinks) && imageLinks.length > 0 ? imageLinks[0] : "";
  const [failed, setFailed] = useState(!src);

  useEffect(() => {
    setFailed(!src);
  }, [src]);

  if (failed || !src) {
    return (
      <div
        className={`img-fallback ${size}`}
        role="img"
        aria-label={`Missing image fallback for ${name || "SKU"}`}
        title={src ? `Broken image URL: ${src}` : "No image link provided"}
      >
        <ImageOff size={size === "hero" ? 22 : 15} aria-hidden="true" />
        <span>{size === "hero" ? "IMAGE FALLBACK" : "NO IMG"}</span>
        {size === "hero" && src ? (
          <span style={{ fontSize: "0.58rem", opacity: 0.85, wordBreak: "break-all" }}>{src}</span>
        ) : null}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={name || "SKU preview"}
      className={size === "hero" ? "sku-hero-img" : "sku-thumb"}
      onError={() => setFailed(true)}
    />
  );
}
