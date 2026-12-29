import * as ex from "excalibur";
import { CURRENT_MAP } from "./maps";
import { images } from "./view/sprites";

export const loader = new ex.Loader([CURRENT_MAP.tiled, ...images]);
