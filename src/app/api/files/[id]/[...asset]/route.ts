import { authorizeRead, errorResponse } from '@/lib/platform/http';
import fs from 'node:fs/promises';
import path from 'node:path';

import {
  getFileMimeType,
  getLibraryDocument,
  resolveWorkspacePath,
  type LibraryDocument,
} from '@/lib/library';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string; asset: string[] }> },
) {
  try {
    await authorizeRead(request);
  } catch (error) {
    return errorResponse(error);
  }
  const { id, asset } = await params;
  const document = getLibraryDocument(id);
  if (!document || asset.length === 0) return new Response('Not found', { status: 404 });

  const sourceFile = resolveWorkspacePath(document.sourcePath);
  const sourceDirectory = path.dirname(sourceFile);
  const resolvedAsset = path.resolve(sourceDirectory, ...asset);
  if (!resolvedAsset.startsWith(`${sourceDirectory}${path.sep}`)) {
    return new Response('Not found', { status: 404 });
  }

  try {
    const body = await fs.readFile(resolvedAsset);
    const assetDocument = { ...document, sourcePath: resolvedAsset } as LibraryDocument;
    return new Response(body, {
      headers: {
        'Content-Type': getFileMimeType(assetDocument),
        'Content-Disposition': 'inline',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch {
    return new Response('Not found', { status: 404 });
  }
}
