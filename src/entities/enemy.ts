export interface EnemyStats {
    maxHp : number,
    hp: number;
    dmg: number;
    speed: number;
    size: number;
    type: number;
    xpDrop: number;
    texture?: string;
}

export const ENEMIES = {
    // Vida base e XP. Os multiplicadores por tipo (TYPE_DAMAGE_MULTIPLIER) valem para dano de projétil:
    // slime (x0.5) é o mais resistente a tiros, goblin (x2) o mais vulnerável.
    slime: {
        maxHp : 8,
        hp: 8,
        dmg: 1,
        speed: 5,
        size: 60,
        type: 2,
        xpDrop: 20,
        texture: "assets/Textures/test1.jpg"
    },
    orc: {
        maxHp : 20,
        hp: 20,
        dmg: 1,
        speed: 4,
        size: 160,
        type: 0,
        xpDrop: 30,
        texture: "assets/Textures/inimigo_2.jpg"
    },
    goblin:{
        maxHp : 60,
        hp: 60,
        dmg: 1,
        speed: 3,
        size: 400,
        type: 1,
        xpDrop: 60,
        texture: "assets/Textures/inimigo_3.jpg"
    }
};

export const TYPE_DAMAGE_MULTIPLIER: { [type: number]: number } = {
    0: 1, 
    1: 2,
    2: 0.5
};

export function getDamageMultiplier(type: number): number {
    return TYPE_DAMAGE_MULTIPLIER[type] ?? 1;
}