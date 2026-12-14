import type { GradeId } from "@/lib/curriculum";

export type UnitNumber = 1 | 2 | 3 | 4 | 5;
export type ZoneNumber = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
export type WeaponLevel = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export type QuizQuestion = {
  id: string;
  unit: UnitNumber;
  subtopic: string;
  prompt: string;
  options: [string, string, string, string];
  answerIndex: 0 | 1 | 2 | 3;
  explanation: string;
};

export type UnitMeta = {
  unit: UnitNumber;
  shortLabel: string;
  title: string;
  range: string;
};

export type GradeQuizConfig = {
  grade: GradeId;
  gradeLabel: string;
  examTitle: string;
  subtitle: string;
  accent: "blue" | "orange";
  units: UnitMeta[];
  questions: QuizQuestion[];
};

export type UpgradeId =
  | "dam"
  | "worker1"
  | "conveyor"
  | "speedCap"
  | "worker2"
  | "zone2Gate"
  | "z2Auto"
  | "z2Mega"
  | "zone3Gate"
  | "z3Auto"
  | "z3Mega"
  | "zone4Gate"
  | "z4Auto"
  | "z4Mega"
  | "zone5Gate"
  | "z5Auto"
  | "z5Mega"
  | "zone6Gate"
  | "z6Auto"
  | "z6Mega"
  | "zone7Gate"
  | "z7Auto"
  | "z7Mega"
  | "zone8Gate"
  | "z8Auto"
  | "z8Mega"
  | "grandFinish";

export type UpgradeIcon =
  | "fence"
  | "worker"
  | "conveyor"
  | "speed"
  | "gate"
  | "soup"
  | "pot"
  | "smoke"
  | "sushi"
  | "oil"
  | "can"
  | "market"
  | "palace"
  | "trophy";

export type UpgradeDef = {
  id: UpgradeId;
  zone: ZoneNumber;
  name: string;
  shortName: string;
  description: string;
  cost: number;
  /** World grid coordinate (x, y) of the glowing upgrade pad */
  wx: number;
  wy: number;
  /** Prerequisite upgrade IDs that must be unlocked before this pad appears */
  requires?: UpgradeId[];
  icon: UpgradeIcon;
};

export type ProductKind =
  | "steak"
  | "soup"
  | "smoked"
  | "sushi"
  | "oil"
  | "can"
  | "dried"
  | "feast";

export type StationKind =
  | "cutting"
  | "campfire"
  | "smokehouse"
  | "sushibar"
  | "refinery"
  | "cannery"
  | "market"
  | "palace";

export type ZoneDef = {
  id: ZoneNumber;
  row: 1 | 2;
  name: string;
  shortName: string;
  productName: string;
  productKind: ProductKind;
  stationKind: StationKind;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  stationX: number;
  stationY: number;
  counterX: number;
  counterY: number;
  cashX: number;
  cashY: number;
  spawnX: number;
  spawnY: number;
  villagerCoat: string;
  villagerCoatDark: string;
  floorTop: string;
  floorBot: string;
  basePrice: number;
  megaPrice: number;
  /** Interactive harvestable resource node inside Zones 2-8 */
  resourceName?: string;
  resourceColor?: string;
  resourceCoreColor?: string;
  resourceHp?: number;
  resourceX?: number;
  resourceY?: number;
  unlockUpgrade?: UpgradeId;
  autoUpgrade?: UpgradeId;
  megaUpgrade?: UpgradeId;
};

export type WeaponTier = {
  level: WeaponLevel;
  name: string;
  shortName: string;
  damage: number;
  range: number;
  swingSpeed: number;
  aoeRadius: number;
  color: string;
  glow: string;
  description: string;
};

export type MissedRecord = {
  questionId: string;
  unit: UnitNumber;
  subtopic: string;
  prompt: string;
  chosenText: string;
  correctText: string;
  explanation: string;
};

export type ShopItemId =
  | "weaponForge"
  | "snowBoots"
  | "workerCrew"
  | "brandBoost"
  | "auroraShow"
  | "empireStar";

export type ShopItemDef = {
  id: ShopItemId;
  name: string;
  shortName: string;
  description: string;
  baseCost: number;
  costMultiplier: number;
  requiresQuiz: boolean;
  requiresVictory?: boolean;
  icon: "sword" | "boots" | "crew" | "brand" | "firework" | "star";
};

export type ShopLevels = Record<ShopItemId, number>;

export type ActiveQuizTrigger =
  | {
      kind: "upgrade";
      upgrade: UpgradeDef;
      question: QuizQuestion;
      shuffledOptions: { text: string; originalIndex: number }[];
    }
  | {
      kind: "weapon";
      nextWeapon: WeaponTier | null; // null => max level fever bonus
      question: QuizQuestion;
      shuffledOptions: { text: string; originalIndex: number }[];
    }
  | {
      kind: "shop";
      shopItem: ShopItemDef;
      cost: number;
      nextLevel: number;
      question: QuizQuestion;
      shuffledOptions: { text: string; originalIndex: number }[];
    };

export type HudSnapshot = {
  cash: number;
  carryingFish: number;
  carryingSteaks: number;
  carryingSoups: number;
  carryingZoneMat: number;
  carryingZoneMatName: string;
  carryingCash: number;
  carryCap: number;
  weaponLevel: WeaponLevel;
  weaponName: string;
  unlockedCount: number;
  totalUpgrades: number;
  unlockedZones: ZoneNumber[];
  currentZone: ZoneNumber;
  zoneCashWaiting: Partial<Record<ZoneNumber, number>>;
  zoneCashFull: Partial<Record<ZoneNumber, boolean>>;
  victoryReached: boolean;
  feverRemaining: number;
  crateActive: boolean;
  crateTimer: number;
  nextUpgradeHint: string;
  correctCount: number;
  wrongCount: number;
  elapsedSec: number;
  shopLevels: ShopLevels;
  empireStars: number;
  prestigeCount: number;
  canAffordShopItem: boolean;
};

export type SavedGameProgress = {
  version: 3;
  grade: GradeId;
  selectedUnits: UnitNumber[];
  cash: number;
  unlocked: UpgradeId[];
  weaponLevel: WeaponLevel;
  shopLevels: ShopLevels;
  empireStars: number;
  prestigeCount: number;
  correctCount: number;
  wrongCount: number;
  elapsedSec: number;
  victoryReached: boolean;
  endlessMode: boolean;
  missed: MissedRecord[];
  seenQuestionIds: string[];
};
