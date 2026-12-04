export interface PlayerStats {
    maxHp: number;
    hp: number;
    dmg: number;
    speed: number;
    atkspeed: number;
    level: number;
    xp: number;
    xpToNextLevel: number;
    weapons: string[];
    shotgunBonusProjectiles: number;
    shotgunBonusSpread: number;
    fastGunBonusAtkSpeed: number;
    // Multiplicador de dano acumulado por arma (id da arma -> multiplicador; ausente = 1).
    damageMultipliers: { [weaponId: string]: number };
    plasmaBonusPierce: number;
    plasmaBonusSize: number;
    // Ricochete da arma inicial: saltos extras e eficiência de cada salto (fração do dano inicial).
    ricochetCount: number;
    ricochetEfficiency: number;
    // Upgrades especiais (níveis múltiplos de 10).
    regenAmount: number;
    defaultFireMultiplier: number;
    fastGunBonusProjectiles: number;
    fastGunBonusSpread: number;
    shotgunForkUpgrades: number;
    plasmaTrailUpgrades: number;
    lifeUpgrades: number;
}

export const PLAYER = {
    player1: {
        maxHp: 10,
        hp: 10,
        dmg: 1,
        speed: 4,
        atkspeed: 2,
        level: 1,
        xp: 0,
        xpToNextLevel: 50,
        weapons: ["default"],
        shotgunBonusProjectiles: 0,
        shotgunBonusSpread: 0,
        fastGunBonusAtkSpeed: 0,
        damageMultipliers: {},
        plasmaBonusPierce: 0,
        plasmaBonusSize: 0,
        ricochetCount: 0,
        ricochetEfficiency: 0.3,
        regenAmount: 1,
        defaultFireMultiplier: 1,
        fastGunBonusProjectiles: 0,
        fastGunBonusSpread: 0,
        shotgunForkUpgrades: 0,
        plasmaTrailUpgrades: 0,
        lifeUpgrades: 0,
    },
};