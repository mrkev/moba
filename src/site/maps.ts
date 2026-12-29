import { TiledResource } from "@excaliburjs/plugin-tiled";
import { ABYSS_RULES, RIFT_RULES, Rules } from "./sim/rules";
import { SIM_OBJECT_CLASSES } from "./view/tiledMapData";

export interface GameMap {
  tiled: TiledResource;
  rules: Rules;
  snow: boolean;
}

function gameMap(path: string, rules: Rules, snow = false): GameMap {
  return {
    tiled: new TiledResource(path, {
      useTilemapCameraStrategy: true,
      // the simulation owns these; returning nothing keeps the plugin from
      // drawing them
      entityClassNameFactories: Object.fromEntries(
        SIM_OBJECT_CLASSES.map((name) => [name, () => undefined])
      ),
    }),
    rules,
    snow,
  };
}

export const MAPS = {
  // three lanes and a jungle
  rift: gameMap("./assets/rift/rift.tmx", RIFT_RULES),
  // one lane, over the ice
  abyss: gameMap("./assets/rift/abyss.tmx", ABYSS_RULES, true),
};

// The map being played; the others aren't loaded.
export const CURRENT_MAP = MAPS.abyss;
