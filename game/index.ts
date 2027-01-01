import type { AppBase, Asset, Entity, StandardMaterial } from 'playcanvas';
import {
  applyLook,
  DEFAULT_LOOK,
  PROTOTYPE,
  PROTOTYPE_LOOK,
  readLook,
  startAtBottom,
  type PrototypeObject,
} from './prototype';

/** As much as this package needs of what Easel gives to packages in a game. */
interface Game {
  onEntities(
    listener: (added: {
      objects: readonly PrototypeObject[];
      entities: ReadonlyMap<string, Entity>;
    }) => void,
  ): void;
}

/** Called by Easel before the scene. Games without the material load nothing more. */
export function setup(app: AppBase, game: Game): () => void {
  const onLoad = (asset: Asset): void => {
    if (asset.name === PROTOTYPE && asset.resource) void show(asset);
  };
  app.assets.on('load', onLoad);
  // Before the first picture, so before static pieces are merged.
  game.onEntities(({ objects, entities }) => {
    startAtBottom(objects, (id) => entities.get(id)?.render?.meshInstances ?? null);
  });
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
