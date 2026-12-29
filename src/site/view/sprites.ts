import * as ex from "excalibur";
import {
  ChampionName,
  Emote,
  EMOTES,
  MinionType,
  MonsterKind,
  Team,
  TurretTier,
} from "../sim/types";
import { fxImages } from "./fx";
import { DirectionalAnim, directionalAnims } from "./DirectionalAnim";

// A character from the asset pack: a 4x7 sheet of 16px frames
export interface UnitSprites {
  readonly animWalk: DirectionalAnim;
  readonly animIdle: DirectionalAnim;
  readonly animAttack: DirectionalAnim;
}

export class CharacterSprites implements UnitSprites {
  readonly image: ex.ImageSource;
  readonly animWalk: DirectionalAnim;
  readonly animIdle: DirectionalAnim;
  readonly animAttack: DirectionalAnim;

  constructor(name: string) {
    this.image = new ex.ImageSource(
      `assets/rift/Actor/Characters/${name}/SpriteSheet.png`
    );
    const spriteSheet = ex.SpriteSheet.fromImageSource({
      image: this.image,
      grid: {
        columns: 4,
        rows: 7,
        spriteHeight: 16,
        spriteWidth: 16,
      },
    });
    this.animWalk = directionalAnims(spriteSheet, {
      down: [0, 4, 8, 12],
      up: [1, 5, 9, 13],
      left: [2, 6, 10, 14],
      right: [3, 7, 11, 15],
    });
    this.animIdle = directionalAnims(spriteSheet, {
      down: [0],
      up: [1],
      left: [2],
      right: [3],
    });
    this.animAttack = directionalAnims(spriteSheet, {
      down: [16],
      up: [17],
      left: [18],
      right: [19],
    });
  }
}

// folders in Actor/Characters
const CHAMPION_ART: Record<ChampionName, string> = {
  cavegirl2: "Cavegirl2",
  caveman2: "Caveman2",
  hunter: "Hunter",
  knight: "Knight",
  samurai: "Samurai",
  ninja: "NinjaDark",
  sorcerer: "SorcererOrange",
  monk: "Monk",
};

function perChampion<T>(create: (art: string) => T): Record<ChampionName, T> {
  return Object.fromEntries(
    Object.entries(CHAMPION_ART).map(([name, art]) => [name, create(art)])
  ) as Record<ChampionName, T>;
}

export const CHAMPION_SPRITES = perChampion((art) => new CharacterSprites(art));

// portraits for the HUD
export const CHAMPION_FACESETS = perChampion(
  (art) => `assets/rift/Actor/Characters/${art}/Faceset.png`
);

export const MINION_SPRITES: Record<
  Team,
  Record<MinionType, CharacterSprites>
> = {
  blue: {
    melee: new CharacterSprites("NinjaBlue"),
    caster: new CharacterSprites("NinjaBlue2"),
  },
  red: {
    melee: new CharacterSprites("NinjaRed"),
    caster: new CharacterSprites("NinjaRed2"),
  },
};

const monsterImage = (name: string) =>
  new ex.ImageSource(`assets/rift/Actor/Monsters/${name}.png`);

const monsterImages: ex.ImageSource[] = [];

// a 4x4 sheet of 16px frames, only walking
function monsterSprites(name: string): UnitSprites {
  const image = monsterImage(name);
  monsterImages.push(image);
  const sheet = ex.SpriteSheet.fromImageSource({
    image,
    grid: { rows: 4, columns: 4, spriteWidth: 16, spriteHeight: 16 },
  });
  const walk = directionalAnims(sheet, {
    down: [0, 4, 8, 12],
    up: [1, 5, 9, 13],
    left: [2, 6, 10, 14],
    right: [3, 7, 11, 15],
  });
  const idle = directionalAnims(sheet, {
    down: [0],
    up: [1],
    left: [2],
    right: [3],
  });
  return { animWalk: walk, animIdle: idle, animAttack: idle };
}

// one row of big frames, facing the same way wherever it goes
function bossSprites(name: string, size: number): UnitSprites {
  const row = (kind: string, columns: number) => {
    const image = monsterImage(name + kind);
    monsterImages.push(image);
    const frames = Array.from({ length: columns }, (_, i) => i);
    return directionalAnims(
      ex.SpriteSheet.fromImageSource({
        image,
        grid: { rows: 1, columns, spriteWidth: size, spriteHeight: size },
      }),
      { down: frames, up: frames, left: frames, right: frames }
    );
  };
  const idle = row("Idle", 5);
  return { animWalk: row("Walk", 6), animIdle: idle, animAttack: idle };
}

export const MONSTER_SPRITES: Record<MonsterKind, UnitSprites> = {
  slime: monsterSprites("Slime"),
  bear: monsterSprites("Bear"),
  cyclops: bossSprites("Cyclop", 50),
};

export const emoteSrc = (emote: Emote) => `assets/rift/Emote/${emote}.png`;

export const emoteImages = Object.fromEntries(
  EMOTES.map((emote) => [emote, new ex.ImageSource(emoteSrc(emote))])
) as Record<Emote, ex.ImageSource>;

const towersImage = new ex.ImageSource(
  "assets/rift/Tilesets/TilesetTowers.png"
);

const towersSheet = ex.SpriteSheet.fromImageSource({
  image: towersImage,
  grid: {
    columns: 12,
    rows: 3,
    spriteHeight: 32,
    spriteWidth: 32,
  },
});

// [column, row] in the towers sheet, matching what the map uses
const TURRET_SPRITES: Record<Team, Record<TurretTier, [number, number]>> = {
  red: { outer: [3, 2], inner: [3, 2], base: [6, 0], nexus: [6, 0] },
  blue: { outer: [6, 1], inner: [6, 1], base: [9, 0], nexus: [9, 0] },
};
const NEXUS_SPRITE: [number, number] = [9, 2];

export function structureSprite(
  team: Team,
  tier: TurretTier | null
): ex.Sprite {
  const [col, row] = tier ? TURRET_SPRITES[team][tier] : NEXUS_SPRITE;
  return towersSheet.getSprite(col, row);
}

const relicImage = new ex.ImageSource("assets/rift/Items/Potion/Medipack.png");

export function relicSprite(): ex.Sprite {
  return relicImage.toSprite();
}

export const images: ex.ImageSource[] = [
  relicImage,
  ...fxImages,
  ...monsterImages,
  ...Object.values(emoteImages),
  towersImage,
  ...Object.values(CHAMPION_SPRITES).map((s) => s.image),
  ...Object.values(MINION_SPRITES).flatMap((byType) =>
    Object.values(byType).map((s) => s.image)
  ),
];
