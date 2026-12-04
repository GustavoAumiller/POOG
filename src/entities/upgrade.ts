import { PlayerStats } from "./player";
import { WEAPONS } from "./guns";
import {
    LIFE_DAMAGE_FACTOR,
    SPECIAL_LEVEL_INTERVAL,
    forkEfficiency,
    plasmaTrailDuration,
    plasmaTrailFraction,
} from "./specials";

export interface Upgrade {
    id: string;
    label: string;
    description: string;
    /** Arma a que o upgrade se refere. Ausente nos upgrades de jogador (vida e velocidade). */
    weaponId?: string;
    /** Miniatura do card quando o upgrade não é de arma (ver ICON_BUILDERS em ui/iconModels.ts). */
    iconModel?: string;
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
        label: "Vida",
        iconModel: "icon_life",
        description: "+20% de vida máxima e atual",
        apply: (stats) => {
            // Composto: o ganho é calculado sobre a vida máxima atual (não a inicial).
            const gain = Math.round(stats.maxHp * 0.2);
            stats.maxHp += gain;
            stats.hp += gain;
        }
    },
    {
        id: "speed",
        label: "Velocidade de Movimento",
        iconModel: "icon_speed",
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
        label: `${weapon.label}: +Dano`,
        description: `+${pct}% do dano atual desta arma`,
        weaponId,
        requiresWeapon: weaponId,
        apply: (stats) => {
            // Multiplicativo: cada upgrade aumenta o dano que a arma já tem, não o dano base.
            stats.damageMultipliers[weaponId] = (stats.damageMultipliers[weaponId] ?? 1) * (1 + weapon.damageGrowth);
        }
    };
}

/** Upgrade que desbloqueia uma arma. Nome e texto vêm de WEAPONS, para nunca divergirem. */
function unlockUpgrade(weaponId: string): Upgrade {
    const name = WEAPONS[weaponId].label;
    return {
        id: `unlock_${weaponId}`,
        label: `Desbloquear ${name}`,
        description: `Adiciona ${name} ao seu arsenal`,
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
    unlockUpgrade("fast_gun"),
    unlockUpgrade("plasma_cannon"),
    unlockUpgrade("shotgun"),

    // Dano (todas as armas)
    damageUpgrade("default"),
    damageUpgrade("fast_gun"),
    damageUpgrade("shotgun"),
    damageUpgrade("plasma_cannon"),

    // Segundo upgrade de cada arma (a arma inicial não tem)
    {
        id: "fast_gun_extra_speed",
        label: `${WEAPONS.fast_gun.label}: +Cadência`,
        description: "+25% de cadência de tiro",
        weaponId: "fast_gun",
        requiresWeapon: "fast_gun",
        apply: (stats) => { stats.fastGunBonusAtkSpeed += FAST_GUN_RATE_STEP; }
    },
    {
        id: "shotgun_extra_projectile",
        label: `${WEAPONS.shotgun.label}: +Quantidade e Dispersão`,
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
        label: `${WEAPONS.plasma_cannon.label}: +Penetração e Tamanho`,
        description: "+1 de penetração e +20 de tamanho do projétil",
        weaponId: "plasma_cannon",
        requiresWeapon: "plasma_cannon",
        apply: (stats) => {
            stats.plasmaBonusPierce += 1;
            stats.plasmaBonusSize += 20;
        }
    },
];

// ---------------------------------------------------------------------------
// Ricochete da arma inicial: até RICOCHET_MAX saltos. Depois disso, o upgrade
// aumenta a eficiência de cada salto (que pode passar de 100%).
// ---------------------------------------------------------------------------
export const RICOCHET_MAX = 8;
const RICOCHET_EFFICIENCY_STEP = 0.15;

/** Montado a cada escolha, porque o texto depende do estado atual do ricochete. */
function ricochetUpgrade(stats: PlayerStats): Upgrade {
    const name = WEAPONS.default.label;
    const efficiency = Math.round(stats.ricochetEfficiency * 100);

    if (stats.ricochetCount < RICOCHET_MAX) {
        return {
            id: "ricochet_count",
            label: `${name}: +Ricochete`,
            description: `+1 ricochete (${stats.ricochetCount}/${RICOCHET_MAX}). Cada salto causa ${efficiency}% do dano inicial`,
            weaponId: "default",
            requiresWeapon: "default",
            apply: (s) => { s.ricochetCount += 1; },
        };
    }

    return {
        id: "ricochet_efficiency",
        label: `${name}: +Eficiência do Ricochete`,
        description: `+${Math.round(RICOCHET_EFFICIENCY_STEP * 100)}% do dano inicial por salto (atual: ${efficiency}%)`,
        weaponId: "default",
        requiresWeapon: "default",
        apply: (s) => { s.ricochetEfficiency += RICOCHET_EFFICIENCY_STEP; },
    };
}

// ---------------------------------------------------------------------------
// Upgrades especiais: só aparecem em níveis múltiplos de SPECIAL_LEVEL_INTERVAL.
// Os textos mostram o valor atual e o próximo, então são montados a cada escolha.
// ---------------------------------------------------------------------------
function pct(value: number): number {
    return Math.round(value * 100);
}

function specialUpgrades(stats: PlayerStats): Upgrade[] {
    const forks = stats.shotgunForkUpgrades;
    const trails = stats.plasmaTrailUpgrades;

    const forkDescription = forks === 0
        ? `Ao acertar o 1º inimigo, a bala se divide em 2 que seguem para trás. Efetividade: ${pct(forkEfficiency(1))}%`
        : `+1 camada de divisão (atual: ${forks}). Efetividade: ${pct(forkEfficiency(forks))}% → ${pct(forkEfficiency(forks + 1))}%`;

    const trailDescription = trails === 0
        ? `Deixa um rastro que causa ${pct(plasmaTrailFraction(1))}% do dano por segundo nos inimigos em cima dele, por ${plasmaTrailDuration(1)} s`
        : `Rastro: dano ${pct(plasmaTrailFraction(trails))}% → ${pct(plasmaTrailFraction(trails + 1))}% por segundo, duração ${plasmaTrailDuration(trails)} s → ${plasmaTrailDuration(trails + 1)} s`;

    return [
        {
            id: "special_default_fire",
            label: `${WEAPONS.default.label}: Cadência Dupla`,
            description: "+100% da cadência de tiro atual",
            weaponId: "default",
            requiresWeapon: "default",
            apply: (s) => { s.defaultFireMultiplier *= 2; },
        },
        {
            id: "special_fast_gun",
            label: `${WEAPONS.fast_gun.label}: Rajada`,
            description: "+2 projéteis por disparo e +10° de dispersão",
            weaponId: "fast_gun",
            requiresWeapon: "fast_gun",
            apply: (s) => {
                s.fastGunBonusProjectiles += 2;
                s.fastGunBonusSpread += 10;
            },
        },
        {
            id: "special_shotgun_fork",
            label: `${WEAPONS.shotgun.label}: Bifurcação`,
            description: forkDescription,
            weaponId: "shotgun",
            requiresWeapon: "shotgun",
            apply: (s) => { s.shotgunForkUpgrades += 1; },
        },
        {
            id: "special_plasma_trail",
            label: `${WEAPONS.plasma_cannon.label}: Rastro`,
            description: trailDescription,
            weaponId: "plasma_cannon",
            requiresWeapon: "plasma_cannon",
            apply: (s) => { s.plasmaTrailUpgrades += 1; },
        },
        {
            id: "special_life",
            label: "Vida: Couraça",
            description: `+1 de regeneração e +${pct(LIFE_DAMAGE_FACTOR)}% de dano em todas as armas`,
            iconModel: "icon_life",
            apply: (s) => {
                s.regenAmount += 1;
                s.lifeUpgrades += 1;
            },
        },
    ];
}

function isAvailable(upgrade: Upgrade, weapons: string[]): boolean {
    if (upgrade.unlocksWeapon) return !weapons.includes(upgrade.unlocksWeapon);
    if (upgrade.requiresWeapon) return weapons.includes(upgrade.requiresWeapon);
    return true;
}

/** Recompensa extra, independente do nível atual do jogador. */
export function getBossRewardChoices(stats: PlayerStats, count: number = 3): Upgrade[] {
    const shuffle = (list: Upgrade[]) => [...list].sort(() => Math.random() - 0.5);
    const specials = shuffle(specialUpgrades(stats).filter((u) => isAvailable(u, stats.weapons)));
    // No início há só dois especiais disponíveis. Completa com desbloqueios e,
    // depois, upgrades normais, sem oferecer especiais de armas bloqueadas.
    const available = WEAPON_UPGRADES.filter((u) => isAvailable(u, stats.weapons));
    const unlocks = shuffle(available.filter((u) => u.unlocksWeapon));
    const normal = shuffle([...available.filter((u) => !u.unlocksWeapon), ricochetUpgrade(stats)]);
    return [...specials, ...unlocks, ...normal].slice(0, count);
}

/**
 * Monta as opções de um nível: a primeira (esquerda) é sempre vida ou velocidade.
 * Em níveis múltiplos de 10, as demais são upgrades especiais; se não houver especiais
 * suficientes (armas ainda bloqueadas), completa com upgrades normais.
 */
export function getUpgradeChoices(stats: PlayerStats, count: number = 4): Upgrade[] {
    const shuffle = (list: Upgrade[]) => [...list].sort(() => Math.random() - 0.5);

    const normalPool = WEAPON_UPGRADES.filter((u) => isAvailable(u, stats.weapons));
    normalPool.push(ricochetUpgrade(stats));

    // Níveis especiais: só upgrades especiais. Completa com normais apenas se faltar opção
    // (por exemplo, armas ainda bloqueadas).
    if (stats.level % SPECIAL_LEVEL_INTERVAL === 0) {
        const specials = shuffle(specialUpgrades(stats).filter((u) => isAvailable(u, stats.weapons)));
        const fill = shuffle(normalPool);
        return [...specials, ...fill].slice(0, count);
    }

    // Demais níveis: vida ou velocidade à esquerda, depois upgrades normais.
    const first = PLAYER_UPGRADES[Math.floor(Math.random() * PLAYER_UPGRADES.length)];
    return [first, ...shuffle(normalPool).slice(0, count - 1)];
}
