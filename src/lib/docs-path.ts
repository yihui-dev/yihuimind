function decodePath(value: string) {
  try {
    return decodeURI(value);
  } catch {
    return value;
  }
}

export function isCurrentDocsUrl(url: string, pathname: string) {
  const decodedUrl = decodePath(url);
  const decodedPathname = decodePath(pathname);

  return decodedPathname === decodedUrl || decodedPathname.startsWith(`${decodedUrl}/`);
}
