import type { Scene } from "@babylonjs/core/scene";
import type { EnemyStats } from "./enemy";
import type { EnemyKind } from "./enemyModel";

/** Balanceamento independente do crescimento por tempo dos mobs comuns. */
export const BOSS = {
    levelInterval: 10,
    baseHp: 100,
    initialSize: 280,
    sizeStep: 20,
    maxSize: 400,
    speed: 2.5,
    contactDamage: 2,
    warningMs: 3000,
    retryMs: 1000,
    minSpawnDistance: 700,
    rewardChoices: 3,
    rewardHealFraction: 0.3,
    // Mobs comuns valem 25% do XP normal durante a presença do boss.
    mobXpMultiplier: 0.25,
};

export interface BossHealth {
    level: number;
    kind: EnemyKind;
    hp: number;
    maxHp: number;
}

export interface BossReward {
    level: number;
    xp: number;
    healed: number;
}

export function getBossStats(level: number): EnemyStats {
    const order = Math.max(1, Math.floor(level / BOSS.levelInterval));
    const hp = BOSS.baseHp * level;
    return {
        hp,
        maxHp: hp,
        size: Math.min(BOSS.maxSize, BOSS.initialSize + BOSS.sizeStep * (order - 1)),
        speed: BOSS.speed,
        dmg: BOSS.contactDamage,
        // A recompensa é entregue pelo jogador, fora do drop normal de XP.
        xpDrop: 0,
    };
}

/** Fila por partida: cada marco entra uma vez, inclusive quando o XP salta níveis. */
export class BossEncounters {
    private nextLevel = BOSS.levelInterval;
    private readonly pending: number[] = [];
    private warningElapsed = 0;
    public active: BossHealth | null = null;

    public reachLevel(level: number): void {
        if (!Number.isFinite(level)) return;
        while (this.nextLevel <= level) {
            this.pending.push(this.nextLevel);
            this.nextLevel += BOSS.levelInterval;
        }
    }

    public get warningLevel(): number | null {
        return this.active ? null : this.pending[0] ?? null;
    }

    /** Chamado apenas durante jogo ativo; pausas não consomem o aviso. */
    public advance(deltaMs: number): number | null {
        if (this.active || this.pending.length === 0) return null;
        this.warningElapsed = Math.min(BOSS.warningMs, this.warningElapsed + Math.max(0, deltaMs));
        return this.warningElapsed >= BOSS.warningMs ? this.pending[0] : null;
    }

    public activate(boss: BossHealth): boolean {
        if (this.active || this.pending[0] !== boss.level) return false;
        this.pending.shift();
        this.warningElapsed = 0;
        this.active = boss;
        return true;
    }

    public finish(boss: BossHealth): void {
        if (this.active === boss) this.active = null;
    }

    public retrySpawn(): void {
        this.warningElapsed = BOSS.warningMs - BOSS.retryMs;
    }

    public reset(): void {
        this.nextLevel = BOSS.levelInterval;
        this.pending.length = 0;
        this.warningElapsed = 0;
        this.active = null;
    }
}

const encounters = new WeakMap<Scene, BossEncounters>();

export function getBossEncounters(scene: Scene): BossEncounters {
    let state = encounters.get(scene);
    if (!state) {
        const created = new BossEncounters();
        state = created;
        encounters.set(scene, created);
        scene.onDisposeObservable.addOnce(() => {
            created.reset();
            encounters.delete(scene);
        });
    }
    return state;
}
