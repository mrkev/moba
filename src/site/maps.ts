import { TiledResource } from "@excaliburjs/plugin-tiled";
import { MapId } from "./lobbyState";
import { ABYSS_RULES, RIFT_RULES, Rules } from "./sim/rules";
import { SIM_OBJECT_CLASSES } from "./view/tiledMapData";

export interface GameMap {
  name: string;
  tiled: TiledResource;
  rules: Rules;
  snow: boolean;
}

function gameMap(
  name: string,
  path: string,
  rules: Rules,
  snow = false
): GameMap {
  return {
    name,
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

export const MAPS: Record<MapId, GameMap> = {
  // one lane, over the ice
  abyss: gameMap("Frozen Bridge", "./assets/rift/abyss.tmx", ABYSS_RULES, true),
  // three lanes and a jungle
  rift: gameMap("Three Lanes", "./assets/rift/rift.tmx", RIFT_RULES),
};
export const MAP_IDS = Object.keys(MAPS) as MapId[];
