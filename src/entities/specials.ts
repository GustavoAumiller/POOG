/**
 * Upgrades especiais: aparecem só em níveis múltiplos de SPECIAL_LEVEL_INTERVAL.
 * As fórmulas ficam aqui para que o menu (upgrade.ts) e o projétil (projectile.ts)
 * usem exatamente os mesmos números.
 */
export const SPECIAL_LEVEL_INTERVAL = 10;

// Bifurcação da escopeta: a 1ª camada tem 80% de efetividade; cada upgrade soma 50%.
export const FORK_BASE_EFFICIENCY = 0.8;
export const FORK_EFFICIENCY_STEP = 0.5;

/** Efetividade das balas bifurcadas, dado o número de upgrades de bifurcação. */
export function forkEfficiency(upgrades: number): number {
    return FORK_BASE_EFFICIENCY + FORK_EFFICIENCY_STEP * (upgrades - 1);
}

// Rastro do canhão de plasma: dano a cada TRAIL_TICK_SECONDS. Cada upgrade soma 20% de dano e 2 s de duração.
export const TRAIL_TICK_SECONDS = 1;

/** Fração do dano da arma causada a cada tick do rastro (30% por segundo na base). */
export function plasmaTrailFraction(upgrades: number): number {
    return 0.3 + 0.2 * (upgrades - 1);
}

/** Duração de cada segmento do rastro, em segundos. */
export function plasmaTrailDuration(upgrades: number): number {
    return 4 + 2 * (upgrades - 1);
}

// Vida: cada upgrade soma +33% ao multiplicador de dano de todas as armas.
export const LIFE_DAMAGE_FACTOR = 0.33;

/**
 * Multiplicador de dano que vem da vida. Fica fora do dano base de propósito: como
 * multiplica o dano já com os upgrados, a vida aumenta o dano de todos os upgrades
 * de arma (efeito retroativo).
 */
export function lifeDamageMultiplier(lifeUpgrades: number): number {
    return 1 + LIFE_DAMAGE_FACTOR * lifeUpgrades;
}
