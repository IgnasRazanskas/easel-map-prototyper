import type { AppBase, Asset, StandardMaterial } from 'playcanvas';
import { applyLook, DEFAULT_LOOK, PROTOTYPE, PROTOTYPE_LOOK, readLook } from './prototype';

/** Called by Easel before the scene. Games without the material load nothing more. */
export function setup(app: AppBase): () => void {
  const onLoad = (asset: Asset): void => {
    if (asset.name === PROTOTYPE && asset.resource) void show(asset);
  };
  app.assets.on('load', onLoad);
  return () => app.assets?.off('load', onLoad);
}

async function show(asset: Asset): Promise<void> {
  const material = asset.resource as StandardMaterial;
  // Right away, so that the first picture has it. The file can only change a few numbers of it.
  applyLook(material, DEFAULT_LOOK);
  const url = asset.getFileUrl()?.replace(nameOf(PROTOTYPE), nameOf(PROTOTYPE_LOOK));
  if (!url) return;
  try {
    const response = await fetch(url);
    if (response.ok) applyLook(material, readLook(await response.json()));
  } catch {
    // Without the file, it keeps the default look.
  }
}

const nameOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1);
