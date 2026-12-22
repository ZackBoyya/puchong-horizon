import { ActivityDef, CAR_SPECS, CarCustomization, CarSpec, STAGE_COSTS } from '../types';

interface SaveState {
  credits: number;
  xp: number;
  selectedCarId: string;
  ownedCars: string[];
  customizations: Record<string, CarCustomization>;
  bests: Record<string, number>;
  stars: Record<string, number>;
}

const STORAGE_KEY = 'puchong-horizon-save-v2';

function defaultCustomization(spec: CarSpec): CarCustomization {
  return {
    paintColor: spec.color,
    rimColor: 0xd1d5db,
    underglowColor: null,
    stage: 0,
    preset: 'balanced',
  };
}

export class ProgressionManager {
  public credits = 15000;
  public xp = 0;
  public selectedCarId = 'horizon-gtr';
  public ownedCars = new Set<string>(['horizon-gtr', 'myvi-king-gt', 'satria-neo-r3', 'saga-street-turbo']);
  public customizations: Record<string, CarCustomization> = {};
  public bests: Record<string, number> = {};
  public stars: Record<string, number> = {};

  constructor() {
    for (const spec of CAR_SPECS) {
      this.customizations[spec.id] = defaultCustomization(spec);
    }
    this.load();
  }

  public get level(): number {
    return Math.floor(1 + Math.sqrt(this.xp / 1200));
  }

  public getSelectedCarSpec(): CarSpec {
    return CAR_SPECS.find((c) => c.id === this.selectedCarId) ?? CAR_SPECS[0];
  }

  public getCustomization(carId: string): CarCustomization {
    if (!this.customizations[carId]) {
      const spec = CAR_SPECS.find((c) => c.id === carId) ?? CAR_SPECS[0];
      this.customizations[carId] = defaultCustomization(spec);
    }
    return this.customizations[carId];
  }

  public isOwned(carId: string): boolean {
    return this.ownedCars.has(carId);
  }

  public selectCar(carId: string): boolean {
    if (!this.ownedCars.has(carId)) return false;
    this.selectedCarId = carId;
    this.save();
    return true;
  }

  public buyCar(spec: CarSpec): boolean {
    if (this.ownedCars.has(spec.id)) return true;
    if (this.credits < spec.priceCr) return false;
    this.credits -= spec.priceCr;
    this.ownedCars.add(spec.id);
    this.selectedCarId = spec.id;
    this.save();
    return true;
  }

  public buyStage(carId: string, stage: 0 | 1 | 2): boolean {
    const custom = this.getCustomization(carId);
    if (stage <= custom.stage) {
      custom.stage = stage;
      this.save();
      return true;
    }
    const cost = STAGE_COSTS[stage];
    if (this.credits < cost) return false;
    this.credits -= cost;
    custom.stage = stage;
    this.save();
    return true;
  }

  public updateCustomization(carId: string, patch: Partial<CarCustomization>): void {
    const cur = this.getCustomization(carId);
    this.customizations[carId] = { ...cur, ...patch };
    this.save();
  }

  public addRewards(cr: number, xpGain: number): { leveledUp: boolean; newLevel: number } {
    const prevLvl = this.level;
    this.credits += Math.max(0, Math.round(cr));
    this.xp += Math.max(0, Math.round(xpGain));
    this.save();
    const newLvl = this.level;
    return { leveledUp: newLvl > prevLvl, newLevel: newLvl };
  }

  public recordActivityScore(act: ActivityDef, value: number, earnedStars: number): boolean {
    const prev = this.bests[act.id];
    const isLowerBetter = act.unit === 's';
    const isNewBest = prev === undefined ? true : isLowerBetter ? value < prev : value > prev;
    if (isNewBest) {
      this.bests[act.id] = value;
    }
    const prevStars = this.stars[act.id] ?? 0;
    if (earnedStars > prevStars) {
      this.stars[act.id] = earnedStars;
    }
    this.save();
    return isNewBest;
  }

  public getTotalStars(): number {
    let total = 0;
    for (const v of Object.values(this.stars)) {
      total += v;
    }
    return total;
  }

  public getMaxStars(activities: ActivityDef[]): number {
    return activities.length * 3;
  }

  private load(): void {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<SaveState>;
      if (typeof parsed.credits === 'number') this.credits = parsed.credits;
      if (typeof parsed.xp === 'number') this.xp = parsed.xp;
      if (typeof parsed.selectedCarId === 'string' && CAR_SPECS.some((c) => c.id === parsed.selectedCarId)) {
        this.selectedCarId = parsed.selectedCarId;
      }
      if (Array.isArray(parsed.ownedCars)) {
        parsed.ownedCars.forEach((id) => this.ownedCars.add(id));
      }
      if (parsed.customizations) {
        for (const [id, c] of Object.entries(parsed.customizations)) {
          if (CAR_SPECS.some((s) => s.id === id)) {
            this.customizations[id] = { ...this.getCustomization(id), ...c };
          }
        }
      }
      if (parsed.bests) Object.assign(this.bests, parsed.bests);
      if (parsed.stars) Object.assign(this.stars, parsed.stars);
    } catch {
      // ignore corrupted storage
    }
  }

  private save(): void {
    try {
      const data: SaveState = {
        credits: this.credits,
        xp: this.xp,
        selectedCarId: this.selectedCarId,
        ownedCars: Array.from(this.ownedCars),
        customizations: this.customizations,
        bests: this.bests,
        stars: this.stars,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      // ignore storage errors
    }
  }
}
