import type { Scene } from "@babylonjs/core/scene";
import { getModelMaterial } from "../entities/modelParts";
import { ROBOT_COLORS } from "../entities/playerModel";
import type { WeaponBuilder, WeaponMaterials } from "../entities/weaponModel";

/**
 * Miniaturas dos upgrades de jogador (vida e velocidade). Mesmo esquema dos modelos
 * de arma: primitivas montadas com ModelParts, em 100 unidades, renderizadas pelo
 * modelPreview. Usam a paleta do robô.
 */

/** Materiais da paleta do robô, no mesmo formato dos materiais das armas. */
export function iconMaterials(scene: Scene): WeaponMaterials {
    const mat = (name: string, hex: string, options?: Parameters<typeof getModelMaterial>[3]) =>
        getModelMaterial(scene, `icon-${name}`, hex, options);
    const light = mat("light", ROBOT_COLORS.light, { emissive: true });
    return {
        mat,
        armor: mat("armor", ROBOT_COLORS.armor, { metallic: 0.35, roughness: 0.5 }),
        dark: mat("dark", ROBOT_COLORS.dark, { metallic: 0.5, roughness: 0.5 }),
        joints: mat("joints", ROBOT_COLORS.joints, { metallic: 0.7, roughness: 0.35 }),
        trim: mat("trim", ROBOT_COLORS.trim, { metallic: 0.6, roughness: 0.3 }),
        light,
        accent: light,
    };
}

/** Bota de perna: cano, pé, bico arredondado e solado. Vira para +Z, como as armas. */
const boot: WeaponBuilder = (k, body, m) => {
    const root = k.pivot("boot", body, 0, 1.5, -8.5);
    k.box("shaft", root, [20, 40, 18], [0, 0, -8], m.armor);
    k.box("cuff", root, [24, 6, 22], [0, 18, -8], m.trim);
    k.box("foot", root, [20, 14, 36], [0, -13, 8], m.armor);
    k.sphere("toe", root, 20, [0, -13, 26], m.armor, [1, 0.8, 1]);
    k.box("sole", root, [22, 4, 42], [0, -22, 8], m.joints);
    k.box("heel", root, [20, 8, 8], [0, -20, -15], m.joints);
    k.box("laces", root, [21, 2, 6], [0, -4, 17], m.light);
    return { length: 0, animate: () => {} };
};

/** Peitoral: placa do tronco com ombreiras, cinto e emblema de luz. */
const armorPlate: WeaponBuilder = (k, body, m) => {
    const root = k.pivot("armor-plate", body);
    k.box("chest", root, [40, 36, 24], [0, 0, 0], m.armor);
    k.box("collar", root, [28, 8, 26], [0, 22, 0], m.dark);
    k.box("belt", root, [36, 8, 22], [0, -24, 0], m.dark);
    for (const side of [-1, 1]) {
        k.sphere(`pauldron-${side}`, root, 20, [side * 24, 12, 0], m.armor, [0.9, 1, 1]);
    }
    k.box("stripe", root, [30, 3, 2], [0, 4, 13], m.trim);
    k.box("emblem", root, [8, 12, 2], [0, -2, 13], m.light);
    return { length: 0, animate: () => {} };
};

export const ICON_BUILDERS: { [iconId: string]: WeaponBuilder } = {
    icon_speed: boot,
    icon_life: armorPlate,
};
