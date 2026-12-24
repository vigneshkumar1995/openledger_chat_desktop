/** Desktop implementation of `next/image`: a plain <img>, since there is no image optimizer. */
export default function Image({ src, alt = "", fill, priority, loader, quality, placeholder, blurDataURL, unoptimized, style, ...rest }) {
  const url = typeof src === "string" ? src : (src?.src ?? src?.default ?? "");
  const cover = fill ? { position: "absolute", inset: 0, width: "100%", height: "100%" } : null;
  return <img {...rest} src={url} alt={alt} loading={priority ? "eager" : (rest.loading ?? "lazy")} decoding="async" style={{ ...cover, ...style }} />;
}
