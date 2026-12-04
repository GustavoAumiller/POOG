export interface EnemyStats {
    maxHp : number,
    hp: number;
    dmg: number;
    speed: number;
    size: number;
    xpDrop: number;
    texture?: string;
}

// Bits separados permitem bloquear boss contra mobs, mantendo mobs livres entre si.
export const ENEMY_COLLISION_GROUPS = { mob: 4, boss: 8 };

export const ENEMIES = {
    // Vida base e XP.
    slime: {
        maxHp : 18,
        hp: 18,
        dmg: 1,
        speed: 3,
        size: 60,
        xpDrop: 25,
        texture: "assets/Textures/test1.jpg"
    },
    orc: {
        maxHp : 100,
        hp: 100,
        dmg: 1,
        speed: 2.8,
        size: 200,
        xpDrop: 250,
        texture: "assets/Textures/inimigo_2.jpg"
    },
    goblin:{
        maxHp : 50,
        hp: 50,
        dmg: 1,
        speed: 2.8,
        size: 160,
        xpDrop: 130,
        texture: "assets/Textures/inimigo_3.jpg"
    }
};
