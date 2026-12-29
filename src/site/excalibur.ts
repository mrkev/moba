import * as ex from "excalibur";
import { MAPS } from "./maps";
import { images } from "./view/sprites";

export const loader = new ex.Loader([
  ...Object.values(MAPS).map((map) => map.tiled),
  ...images,
]);
