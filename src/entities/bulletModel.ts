import { Color3 } from "@babylonjs/core/Maths/math.color";
import "@babylonjs/core/Rendering/outlineRenderer"; // necessário para o contorno dos tiros
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { FORWARD, getModelMaterial, ModelMaterialOptions, ModelParts } from "./modelParts";

/**
 * Modelos dos tiros. Cada um é desenhado com 100 unidades de diâmetro e a ponta em +Z;
 * aqui ele é escalado para o diâmetro da arma e unido numa única malha, que o
 * Projectile usa como base para criar instâncias (leve, como as esferas de antes).
 */

/**
 * Tamanho visual de cada tiro em relação ao diâmetro da arma (guns.ts).
 * Só muda o desenho: a área de acerto continua sendo o diâmetro da arma.
 * Larguras resultantes: pistola ~18, sniper ~28 (a maior), metralhadora ~15, shotgun ~17.
 */
export const BULLET_VISUAL_SCALE: { [weaponId: string]: number } = {
    default: 0.36,
    plasma_cannon: 0.28,
    fast_gun: 0.6,
    shotgun: 0.42,
};
type BulletBuilder = (k: ModelParts, root: TransformNode, mat: MatFn) => { outline?: { color: string; width: number } };
type MatFn = (name: string, hex: string, options?: ModelMaterialOptions) => ReturnType<typeof getModelMaterial>;

// Pistola: bala clássica amarela
const pistol: BulletBuilder = (k, root, mat) => {
    const tip = mat("tip", "#FFFF00", { glow: 0.55, roughness: 0.3, metallic: 0.3 });
    const casing = mat("casing", "#E6C200", { glow: 0.4, roughness: 0.35, metallic: 0.5 });
    const rim = mat("rim", "#B39100", { glow: 0.3, roughness: 0.4, metallic: 0.5 });
    k.cylinder("casing", root, 80, 100, [0, 0, -40], casing, FORWARD, { tessellation: 16 });
    k.cylinder("groove", root, 6, 90, [0, 0, -72], rim, FORWARD, { tessellation: 16 });
    k.cylinder("rim", root, 10, 106, [0, 0, -82], rim, FORWARD, { tessellation: 16 });
    k.cylinder("neck", root, 18, 96, [0, 0, 9], tip, FORWARD, { bottom: 100, tessellation: 16 });
    k.sphere("ogive", root, 96, [0, 0, 18], tip, [1, 1, 1.5], 16);
    return {};
};

// Sniper / canhão de plasma: mais longa e pontuda, roxa
const sniper: BulletBuilder = (k, root, mat) => {
    const tip = mat("tip", "#B84DFF", { glow: 0.7, roughness: 0.25, metallic: 0.3 });
    const casing = mat("casing", "#9900FF", { glow: 0.45, roughness: 0.3, metallic: 0.5 });
    const rim = mat("rim", "#5A0096", { glow: 0.3, roughness: 0.4, metallic: 0.5 });
    const core = mat("core", "#E7C2FF", { emissive: true });
    k.cylinder("casing", root, 120, 90, [0, 0, -60], casing, FORWARD, { tessellation: 16 });
    k.cylinder("rim", root, 10, 96, [0, 0, -124], rim, FORWARD, { tessellation: 16 });
    k.cylinder("band-1", root, 6, 94, [0, 0, -95], rim, FORWARD, { tessellation: 16 });
    k.cylinder("band-2", root, 6, 94, [0, 0, -30], rim, FORWARD, { tessellation: 16 });
    // ombro mais curto: ajustado no Babylon Editor
    k.cylinder("shoulder", root, 24, 90, [0, 0, 12], casing, FORWARD, { top: 56, tessellation: 16 })
        .scaling.set(0.99, 0.8, 0.85);
    k.cylinder("bullet", root, 30, 56, [0, 0, 39], tip, FORWARD, { tessellation: 16 });
    k.cylinder("point", root, 100, 56, [0, 0, 104], tip, FORWARD, { top: 0, tessellation: 16 });
    k.cylinder("glow-line", root, 4, 58, [0, 0, 54], core, FORWARD, { tessellation: 16 });
    return {};
};

// Metralhadora: projétil pequeno e simples (preto, com brilho e contorno branco)
const machinegun: BulletBuilder = (k, root, mat) => {
    const body = mat("body", "#000000", { roughness: 0.25, metallic: 0.2 });
    const white = mat("white", "#FFFFFF", { emissive: true });
    k.sphere("body", root, 100, [0, 0, 0], body, [1, 1, 1.5], 16);
    k.sphere("shine", root, 16, [-22, 26, 20], white, [0.6, 1, 2.4], 8);
    return { outline: { color: "#FFFFFF", width: 1.2 } };
};

// Shotgun: cartucho cartunesco vermelho
const shotgun: BulletBuilder = (k, root, mat) => {
    const red = mat("red", "#FF0000", { glow: 0.35, roughness: 0.45 });
    const redDark = mat("red-dark", "#9E0000", { glow: 0.2, roughness: 0.6 });
    const brass = mat("brass", "#FFC23A", { metallic: 0.6, roughness: 0.3, glow: 0.15 });
    const shell = root;
    k.cylinder("tube", shell, 100, 100, [0, 0, 10], red, FORWARD, { tessellation: 14 });
    k.cylinder("crimp", shell, 12, 100, [0, 0, 66], red, FORWARD, { top: 62, tessellation: 14 });
    k.cylinder("crimp-center", shell, 4, 40, [0, 0, 73], redDark, FORWARD, { tessellation: 14 });
    for (let i = 0; i < 6; i++) {
        k.box(`crimp-line-${i}`, shell, [4, 58, 2], [0, 0, 73], redDark, [0, 0, (i / 6) * Math.PI]);
    }
    k.cylinder("brass", shell, 34, 106, [0, 0, -53], brass, FORWARD, { tessellation: 14 });
    k.cylinder("brass-rim", shell, 8, 118, [0, 0, -72], brass, FORWARD, { tessellation: 14 });
    k.cylinder("primer", shell, 3, 30, [0, 0, -77], redDark, FORWARD, { tessellation: 12 });
    // faixa mais larga: ajustada no Babylon Editor
    k.cylinder("band", shell, 14, 102, [0, 0, 8], redDark, FORWARD, { tessellation: 14 }).scaling.x = 1.05;
    return { outline: { color: "#000000", width: 1.6 } };
};

const BULLETS: { [weaponId: string]: BulletBuilder } = {
    default: pistol,
    plasma_cannon: sniper,
    fast_gun: machinegun,
    shotgun: shotgun,
};

/** Cria a malha base (desativada) do tiro, já no tamanho do diâmetro. Retorna null se a arma não tiver modelo. */
export function createBulletBase(scene: Scene, weaponId: string, diameter: number): Mesh | null {
    const build = BULLETS[weaponId];
    if (!build) return null;

    const prefix = `bullet-${weaponId}`;
    const k = new ModelParts(scene, prefix);
    const root = new TransformNode(`${prefix}-root`, scene);
    const scale = (diameter / 100) * (BULLET_VISUAL_SCALE[weaponId] ?? 1);
    root.scaling.setAll(scale);

    const mat: MatFn = (name, hex, options) => getModelMaterial(scene, `${prefix}-${name}`, hex, options);
    const { outline } = build(k, root, mat);

    root.computeWorldMatrix(true);
    for (const part of k.parts) part.computeWorldMatrix(true);

    // Une tudo numa malha só (com submateriais), mantendo o tamanho e a orientação.
    const merged = Mesh.MergeMeshes(k.parts, true, true, undefined, false, true);
    root.dispose();
    if (!merged) return null;

    merged.name = `ProjectileBase_${weaponId}_${diameter}`;
    merged.isPickable = false;
    merged.checkCollisions = false;
    if (outline) {
        merged.renderOutline = true;
        merged.outlineColor = Color3.FromHexString(outline.color);
        merged.outlineWidth = outline.width * scale;
    }
    return merged;
}
