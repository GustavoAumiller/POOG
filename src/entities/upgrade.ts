import { PlayerStats } from "./player";
import { WEAPONS } from "./guns";

export interface Upgrade {
    id: string;
    label: string;
    description: string;
    /** Arma a que o upgrade se refere. Ausente nos upgrades de jogador (vida e velocidade). */
    weaponId?: string;
    /** Só aparece depois que esta arma estiver desbloqueada. */
    requiresWeapon?: string;
    /** Arma que este upgrade desbloqueia; some da escolha depois de pego. */
    unlocksWeapon?: string;
    apply: (stats: PlayerStats) => void;
}

// ---------------------------------------------------------------------------
// Opção fixa da esquerda: sempre vida ou velocidade de movimento.
// ---------------------------------------------------------------------------
export const PLAYER_UPGRADES: Upgrade[] = [
    {
        id: "life",
        label: "❤️ Vida",
        description: "+2 de vida máxima e cura 2 de HP",
        apply: (stats) => {
            stats.maxHp += 2;
            stats.hp = Math.min(stats.hp + 2, stats.maxHp);
        }
    },
    {
        id: "speed",
        label: "👟 Velocidade de Movimento",
        description: "+15% de velocidade de movimento",
        apply: (stats) => { stats.speed *= 1.15; }
    },
];

// ---------------------------------------------------------------------------
// Upgrades de arma. Cada arma tem "+Dano" e, exceto a arma inicial, um segundo upgrade próprio.
// ---------------------------------------------------------------------------

/** Upgrade de dano de uma arma. O crescimento vem de WEAPONS, então o texto nunca fica desatualizado. */
function damageUpgrade(weaponId: string): Upgrade {
    const weapon = WEAPONS[weaponId];
    const pct = Math.round(weapon.damageGrowth * 100);
    return {
        id: `dmg_${weaponId}`,
        label: `🗡️ ${weapon.label}: +Dano`,
        description: `+${pct}% do dano base desta arma`,
        weaponId,
        requiresWeapon: weaponId,
        apply: (stats) => {
            stats.damageLevels[weaponId] = (stats.damageLevels[weaponId] ?? 0) + 1;
        }
    };
}

/** Upgrade que desbloqueia uma arma. */
function unlockUpgrade(weaponId: string, label: string, description: string): Upgrade {
    return {
        id: `unlock_${weaponId}`,
        label,
        description,
        weaponId,
        unlocksWeapon: weaponId,
        apply: (stats) => {
            if (!stats.weapons.includes(weaponId)) stats.weapons.push(weaponId);
        }
    };
}

// Cadência: cada pegada soma 25% da cadência base (3x). Sem o +0,75 o texto e o efeito não batiam.
const FAST_GUN_RATE_STEP = 0.75;

export const WEAPON_UPGRADES: Upgrade[] = [
    // Desbloqueios
    unlockUpgrade("fast_gun", "🔓 Desbloquear Metralhadora", "Adiciona a Metralhadora ao seu arsenal"),
    unlockUpgrade("plasma_cannon", "🔓 Desbloquear Sniper", "Adiciona o Sniper ao seu arsenal"),
    unlockUpgrade("shotgun", "🔓 Desbloquear Shotgun", "Adiciona a Shotgun ao seu arsenal"),

    // Dano (todas as armas)
    damageUpgrade("default"),
    damageUpgrade("fast_gun"),
    damageUpgrade("shotgun"),
    damageUpgrade("plasma_cannon"),

    // Segundo upgrade de cada arma (a arma inicial não tem)
    {
        id: "fast_gun_extra_speed",
        label: "⚡ Metralhadora: +Cadência",
        description: "+25% de cadência de tiro",
        weaponId: "fast_gun",
        requiresWeapon: "fast_gun",
        apply: (stats) => { stats.fastGunBonusAtkSpeed += FAST_GUN_RATE_STEP; }
    },
    {
        id: "shotgun_extra_projectile",
        label: "💥 Shotgun: +Quantidade e Dispersão",
        description: "+1 projétil e +10° de dispersão",
        weaponId: "shotgun",
        requiresWeapon: "shotgun",
        apply: (stats) => {
            stats.shotgunBonusProjectiles += 1;
            stats.shotgunBonusSpread += 10;
        }
    },
    {
        id: "plasma_extra_pierce",
        label: "🟣 Sniper: +Penetração e Tamanho",
        description: "+1 de penetração e +20 de tamanho do projétil",
        weaponId: "plasma_cannon",
        requiresWeapon: "plasma_cannon",
        apply: (stats) => {
            stats.plasmaBonusPierce += 1;
            stats.plasmaBonusSize += 20;
        }
    },
];

function isAvailable(upgrade: Upgrade, weapons: string[]): boolean {
    if (upgrade.unlocksWeapon) return !weapons.includes(upgrade.unlocksWeapon);
    if (upgrade.requiresWeapon) return weapons.includes(upgrade.requiresWeapon);
    return true;
}

/**
 * Monta as opções de um nível: a primeira (esquerda) é sempre vida ou velocidade,
 * as demais são upgrades de arma disponíveis, sem repetição.
 */
export function getUpgradeChoices(stats: PlayerStats, count: number = 4): Upgrade[] {
    const first = PLAYER_UPGRADES[Math.floor(Math.random() * PLAYER_UPGRADES.length)];

    const pool = WEAPON_UPGRADES.filter((u) => isAvailable(u, stats.weapons));
    const shuffled = [...pool].sort(() => Math.random() - 0.5);

    return [first, ...shuffled.slice(0, count - 1)];
}
