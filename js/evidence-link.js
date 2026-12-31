// Excel-safe URL -> existing authenticated detail route, before login.
export function evidenceDestination(href) {
  const url = new URL(href);
  const id = url.searchParams.get("entry");
  if (!id || !id.trim() || id.length > 512 || /[\u0000-\u001f\u007f]/.test(id)) return null;
  url.searchParams.delete("entry");
  url.hash = `/entries/${encodeURIComponent(id)}`;
  return url.href;
}
