import path from 'path';
import { unlink, rm } from 'fs/promises';
import { existsSync, readdirSync } from 'fs';
import { findAdByFile, readAd } from '@/lib/yaml/ads';
import { resolveImageMatches } from '@/lib/images/resolve';
import { removeFromQueue } from '@/lib/publish-throttle/store';
import { toNFC } from '@/lib/images/normalize';

/**
 * Remove an ad from the workspace: its referenced images, its YAML and the then empty per-ad folder.
 * Returns the resolved YAML path, or null when the file does not exist.
 */
export async function removeAdFiles(workspace: string, filePath: string): Promise<string | null> {
  const result = await findAdByFile(filePath, workspace);
  if (!result) return null;

  const { path: resolvedPath } = result;
  const adDir = path.dirname(resolvedPath);
  const ad = await readAd(resolvedPath);
  const adsRoot = path.join(workspace, 'ads');

  for (const match of resolveImageMatches(adDir, (ad.images as string[]) ?? [])) {
    await unlink(match);
  }
  await unlink(resolvedPath);
  await removeFromQueue(workspace, [toNFC(path.relative(workspace, resolvedPath))]);

  // Template-agnostic (honors any folder_name_template): never deletes unrecognized files or the ads root.
  if (adDir !== adsRoot && existsSync(adDir) && readdirSync(adDir).length === 0) {
    await rm(adDir, { recursive: true, force: true });
  }
  return resolvedPath;
}
