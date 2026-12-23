export type RoadClass = 'motorway' | 'primary' | 'secondary' | 'residential' | 'service';
export type BuildingKind = 'shophouse' | 'commercial' | 'highrise' | 'residential' | 'industrial';
export type TimeOfDay = 'sunset' | 'midday' | 'midnight' | 'dawn';
export type WeatherMode = 'clear' | 'overcast' | 'rain';
export type CameraMode = 'chase-close' | 'chase-far' | 'hood' | 'orbit';
export type HandlingPreset = 'balanced' | 'drift' | 'grip';

export interface Bounds2D {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface MapMeta {
  name: string;
  originLat: number;
  originLon: number;
  bbox: {
    south: number;
    west: number;
    north: number;
    east: number;
  };
  bounds: Bounds2D;
  generatedAt: string;
}

export interface ElevationGrid {
  cols: number;
  rows: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  values: number[];
  source: string;
}

export interface RoadWay {
  id: number;
  cls: RoadClass;
  name: string;
  ref: string;
  width: number;
  oneway: boolean;
  bridge: boolean;
  layer: number;
  points: [number, number][];
}

export interface RailWay {
  id: number;
  name: string;
  points: [number, number][];
}

export interface StationNode {
  id: number;
  name: string;
  x: number;
  z: number;
}

export interface BuildingFootprint {
  id: number;
  kind: BuildingKind;
  height: number;
  name?: string;
  ring: [number, number][];
}

export interface AreaPolygon {
  id: number;
  ring: [number, number][];
}

export interface MapData {
  meta: MapMeta;
  elevation: ElevationGrid;
  roads: RoadWay[];
  rails: RailWay[];
  stations: StationNode[];
  buildings: BuildingFootprint[];
  parks: AreaPolygon[];
  water: AreaPolygon[];
}

export interface LandmarkCoord {
  id: string;
  name: string;
  subtitle: string;
  lat: number;
  lon: number;
  x: number;
  z: number;
  color: string;
}

export interface CarSpec {
  id: string;
  name: string;
  category: string;
  color: number;
  accentColor: number;
  maxSpeedKmh: number;
  accel: number;
  brake: number;
  grip: number;
  driftGrip: number;
  turnRate: number;
  length: number;
  width: number;
  height: number;
  nitroPower: number;
  bodyStyle: 'coupe' | 'hatch' | 'sedan' | 'supercar';
  priceCr: number;
  plateText: string;
}

export interface CarCustomization {
  paintColor: number;
  rimColor: number;
  underglowColor: number | null;
  stage: 0 | 1 | 2;
  preset: HandlingPreset;
}

export interface RivalRecord {
  driver: string;
  car: string;
  value: number;
}

export type ActivityType = 'speedtrap' | 'driftzone' | 'race';

export interface ActivityDef {
  id: string;
  type: ActivityType;
  name: string;
  subtitle: string;
  x: number;
  z: number;
  heading?: number;
  radius?: number;
  /** Thresholds for 1, 2, 3 stars (km/h for speedtrap, points for driftzone, target seconds [1★, 2★, 3★] for race) */
  stars?: [number, number, number];
  /** For drift zones: trigger area along a polyline */
  zonePoints?: [number, number][];
  zoneWidth?: number;
  /** For street races: ordered checkpoint world coordinates */
  checkpoints?: [number, number][];
  /** Local Puchong rival leaderboard entries */
  rivals?: RivalRecord[];
  /** Optional best score/time key suffix */
  unit?: 'km/h' | 'pts' | 's';
}

export interface SpawnPoint {
  x: number;
  y: number;
  z: number;
  heading: number;
  roadName: string;
}

export interface NearestRoadResult {
  dist: number;
  x: number;
  z: number;
  surfaceY: number;
  tangentX: number;
  tangentZ: number;
  road: RoadWay;
  onRoad: boolean;
  onBridge: boolean;
}

export const ORIGIN_LAT = 3.0455;
export const ORIGIN_LON = 101.6195;
export const METERS_PER_DEG_LAT = 110574;
export const METERS_PER_DEG_LON = 111320 * Math.cos((ORIGIN_LAT * Math.PI) / 180);

export function latLonToWorld(lat: number, lon: number): [number, number] {
  return [
    (lon - ORIGIN_LON) * METERS_PER_DEG_LON,
    -(lat - ORIGIN_LAT) * METERS_PER_DEG_LAT,
  ];
}

export function createLandmarkCoords(): LandmarkCoord[] {
  const defs: Array<{ id: string; name: string; subtitle: string; lat: number; lon: number; color: string }> = [
    {
      id: 'ioi-mall',
      name: 'IOI Mall Puchong',
      subtitle: 'Flagship Shopping Mall & Skybridge',
      lat: 3.0452,
      lon: 101.6182,
      color: '#38bdf8',
    },
    {
      id: 'lrt-ioi',
      name: 'LRT IOI Puchong Jaya',
      subtitle: 'Sri Petaling Line Elevated Station',
      lat: 3.04802,
      lon: 101.62104,
      color: '#22d3ee',
    },
    {
      id: 'ioi-boulevard',
      name: 'IOI Boulevard',
      subtitle: 'Commercial Hub & Twin Towers',
      lat: 3.0457,
      lon: 101.6214,
      color: '#a78bfa',
    },
    {
      id: 'jalan-kenari',
      name: 'Jalan Kenari',
      subtitle: 'Neon Shophouse Dining & Night District',
      lat: 3.0431,
      lon: 101.6211,
      color: '#fb923c',
    },
    {
      id: 'jalan-merak',
      name: 'Jalan Merak Hills',
      subtitle: 'Bukit Puchong Jaya Residential Climb',
      lat: 3.0525,
      lon: 101.6211,
      color: '#4ade80',
    },
    {
      id: 'setiawalk',
      name: 'SetiaWalk Puchong',
      subtitle: 'Waterfront Retail & Entertainment Plaza',
      lat: 3.0308,
      lon: 101.6163,
      color: '#f472b6',
    },
    {
      id: 'lrt-pbp',
      name: 'LRT Pusat Bandar Puchong',
      subtitle: 'Southern LDP Transit Station',
      lat: 3.03316,
      lon: 101.61608,
      color: '#22d3ee',
    },
    {
      id: 'lotus-puchong',
      name: "Lotus's Puchong",
      subtitle: 'Pusat Bandar Puchong Hypermarket',
      lat: 3.03484,
      lon: 101.61544,
      color: '#14b8a6',
    },
    {
      id: 'skypod-binary',
      name: 'SkyPod & Binary Uni',
      subtitle: 'High-Rise Towers & IOI Business Park',
      lat: 3.04210,
      lon: 101.61945,
      color: '#60a5fa',
    },
    {
      id: 'casa-square',
      name: 'Casa Square & Rio',
      subtitle: 'Puchong Jaya North Commercial Plaza',
      lat: 3.04916,
      lon: 101.62269,
      color: '#facc15',
    },
    {
      id: 'ldp-toll-plaza',
      name: 'Plaza Tol LDP (E11)',
      subtitle: "Multi-Lane Touch 'n Go / SmartTAG / RFID",
      lat: 3.05346,
      lon: 101.62149,
      color: '#34d399',
    },
  ];
  return defs.map((d) => {
    const [x, z] = latLonToWorld(d.lat, d.lon);
    return { ...d, x, z };
  });
}

export const LANDMARKS: LandmarkCoord[] = createLandmarkCoords();

export const SHOWROOM_PAD = {
  x: -95,
  z: 210,
  heading: 0.35,
};

export interface PitStopDef {
  id: string;
  name: string;
  brand: 'PETRONAS' | 'SHELL';
  subtitle: string;
  x: number;
  z: number;
  rotY: number;
  color: string;
}

export const PIT_STOPS: PitStopDef[] = [
  {
    id: 'pit-petronas',
    name: 'Petronas Pit-Stop',
    brand: 'PETRONAS',
    subtitle: 'Drive-Through 100% NOS Refill',
    x: 95,
    z: -200,
    rotY: -0.22,
    color: '#00a19c',
  },
  {
    id: 'pit-shell',
    name: 'Shell Pit-Stop',
    brand: 'SHELL',
    subtitle: 'Drive-Through 100% NOS Refill',
    x: -184,
    z: 520,
    rotY: 0.18,
    color: '#facc15',
  },
];

export const CAR_SPECS: CarSpec[] = [
  {
    id: 'myvi-king-gt',
    name: 'Perodua Myvi GT',
    category: 'MALAYSIAN KING HATCH',
    color: 0xf4f6f9,
    accentColor: 0x18181b,
    maxSpeedKmh: 242,
    accel: 29.5,
    brake: 45,
    grip: 10.4,
    driftGrip: 2.6,
    turnRate: 3.05,
    length: 3.89,
    width: 1.76,
    height: 1.50,
    nitroPower: 16.5,
    bodyStyle: 'hatch',
    priceCr: 0,
    plateText: 'PRK 6118',
  },
  {
    id: 'satria-neo-r3',
    name: 'Satria Neo R3',
    category: 'MALAYSIAN HOT HATCH',
    color: 0xe62e2d,
    accentColor: 0x1e1e22,
    maxSpeedKmh: 238,
    accel: 28,
    brake: 46,
    grip: 10.6,
    driftGrip: 2.65,
    turnRate: 2.95,
    length: 3.92,
    width: 1.78,
    height: 1.38,
    nitroPower: 16,
    bodyStyle: 'hatch',
    priceCr: 0,
    plateText: 'WRM 3003',
  },
  {
    id: 'horizon-gtr',
    name: 'Horizon GT-R',
    category: 'JDM STREET COUPÉ',
    color: 0x1d6ff2,
    accentColor: 0x101828,
    maxSpeedKmh: 268,
    accel: 30,
    brake: 42,
    grip: 9.2,
    driftGrip: 2.35,
    turnRate: 2.55,
    length: 4.55,
    width: 1.92,
    height: 1.32,
    nitroPower: 18,
    bodyStyle: 'coupe',
    priceCr: 0,
    plateText: 'VJP 35',
  },
  {
    id: 'saga-street-turbo',
    name: 'Saga BLM Turbo',
    category: 'MALAYSIAN DRIFT SEDAN',
    color: 0x10b981,
    accentColor: 0x111827,
    maxSpeedKmh: 248,
    accel: 30,
    brake: 42,
    grip: 8.8,
    driftGrip: 2.15,
    turnRate: 2.85,
    length: 4.28,
    width: 1.76,
    height: 1.40,
    nitroPower: 17,
    bodyStyle: 'sedan',
    priceCr: 0,
    plateText: 'BPE 8828',
  },
  {
    id: 'touge-type-r',
    name: 'Touge Type-R FL5',
    category: 'JDM TRACK SEDAN',
    color: 0xf8fafc,
    accentColor: 0xdc2626,
    maxSpeedKmh: 282,
    accel: 33,
    brake: 48,
    grip: 11.2,
    driftGrip: 2.45,
    turnRate: 2.78,
    length: 4.58,
    width: 1.89,
    height: 1.35,
    nitroPower: 19,
    bodyStyle: 'sedan',
    priceCr: 10000,
    plateText: 'VKL 99',
  },
  {
    id: 'hyper-apex-v10',
    name: 'Hyper Apex V10',
    category: 'LDP HYPERCAR',
    color: 0xff6a14,
    accentColor: 0x16191f,
    maxSpeedKmh: 320,
    accel: 38,
    brake: 50,
    grip: 10.0,
    driftGrip: 2.15,
    turnRate: 2.45,
    length: 4.68,
    width: 2.04,
    height: 1.18,
    nitroPower: 22,
    bodyStyle: 'supercar',
    priceCr: 22000,
    plateText: 'PUTRA 10',
  },
];

export const PAINT_SWATCHES: Array<{ name: string; hex: number }> = [
  { name: 'Pearl White', hex: 0xf4f6f9 },
  { name: 'Electric Blue', hex: 0x0284c7 },
  { name: 'Puchong Blue', hex: 0x1d6ff2 },
  { name: 'Satria Red', hex: 0xe62e2d },
  { name: 'Myvi King', hex: 0xfacc15 },
  { name: 'Petronas Green', hex: 0x10b981 },
  { name: 'Horizon Orange', hex: 0xff6a14 },
  { name: 'Midnight Purple', hex: 0x7c3aed },
  { name: 'Stealth Matte', hex: 0x27272a },
];

export const RIM_SWATCHES: Array<{ name: string; hex: number }> = [
  { name: 'Alloy Silver', hex: 0xd1d5db },
  { name: 'TE37 Bronze', hex: 0xb45309 },
  { name: 'Gloss Black', hex: 0x18181b },
  { name: 'Championship White', hex: 0xf8fafc },
  { name: 'Gold Mesh', hex: 0xeab308 },
];

export const UNDERGLOW_SWATCHES: Array<{ name: string; hex: number | null }> = [
  { name: 'Off', hex: null },
  { name: 'Cyan', hex: 0x06b6d4 },
  { name: 'Magenta', hex: 0xec4899 },
  { name: 'Amber', hex: 0xf59e0b },
  { name: 'Emerald', hex: 0x10b981 },
];

export const STAGE_COSTS: Record<0 | 1 | 2, number> = {
  0: 0,
  1: 4500,
  2: 9500,
};
