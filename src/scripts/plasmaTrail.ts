import { AbstractMesh, Color3, Mesh, MeshBuilder, Scene, StandardMaterial } from "@babylonjs/core";
import { ARENA } from "../entities/arena";
import { TRAIL_TICK_SECONDS } from "../entities/specials";

/**
 * Rastro do canhão de plasma. A bala deixa segmentos no chão pelo caminho; cada segmento
 * dura alguns segundos e, a cada TRAIL_TICK_SECONDS, causa dano em todos os inimigos
 * que estiverem em cima dele.
 */

/** Raio da malha-base do disco (cada segmento é escalado a partir dela). */
const BASE_RADIUS = 60;
/** Raio do rastro em relação ao raio do projétil: o rastro acompanha o tamanho da bala. */
export const TRAIL_SIZE_RATIO = 1.2;
/** Distância entre segmentos enquanto a bala voa. */
export const TRAIL_SPACING = 40;

interface Segment {
    mesh: AbstractMesh;
    radius: number;
    x: number;
    z: number;
    damage: number;
    expiresAt: number;
    nextTick: number;
}

const segments: Segment[] = [];
let clock = 0;
let base: Mesh | null = null;

/** Malha-base do segmento: cada segmento é uma instância leve dela. */
function getBase(scene: Scene): Mesh {
    if (!base || base.isDisposed()) {
        const material = new StandardMaterial("plasma-trail-material", scene);
        material.diffuseColor = new Color3(0.6, 0, 1);
        material.emissiveColor = new Color3(0.4, 0, 0.8);
        material.alpha = 0.35;
        material.backFaceCulling = false;

        base = MeshBuilder.CreateDisc("plasma-trail", { radius: BASE_RADIUS, tessellation: 24 }, scene);
        base.material = material;
        base.setEnabled(false);
        base.isPickable = false;
    }
    return base;
}

/** Deixa um segmento de rastro no ponto (x, z) do chão. */
export function dropTrailSegment(
    scene: Scene,
    x: number,
    z: number,
    damage: number,
    duration: number,
    radius: number
): void {
    const mesh = getBase(scene).createInstance("plasma-trail-segment");
    mesh.position.set(x, ARENA.floorY + 1, z);
    mesh.scaling.setAll(radius / BASE_RADIUS);
    // O disco nasce no plano XY; girado, fica deitado no chão.
    mesh.rotation.x = Math.PI / 2;
    mesh.isPickable = false;

    segments.push({
        mesh,
        radius,
        x,
        z,
        damage,
        expiresAt: clock + duration,
        nextTick: clock + TRAIL_TICK_SECONDS,
    });
}

/** Avança o tempo do rastro, causa os ticks de dano e remove segmentos vencidos. */
export function updateTrail(dt: number, enemies: AbstractMesh[]): void {
    clock += dt;

    for (let i = segments.length - 1; i >= 0; i--) {
        const segment = segments[i];

        if (clock >= segment.expiresAt) {
            segment.mesh.dispose();
            segments.splice(i, 1);
            continue;
        }

        if (clock >= segment.nextTick) {
            segment.nextTick += TRAIL_TICK_SECONDS;
            tick(segment, enemies);
        }
    }
}

function tick(segment: Segment, enemies: AbstractMesh[]): void {
    // Cópia: receber dano pode remover inimigos da lista original no meio do laço.
    for (const enemy of [...enemies]) {
        if (enemy.isDisposed()) continue;

        const dx = enemy.position.x - segment.x;
        const dz = enemy.position.z - segment.z;
        const enemyRadius = (enemy.metadata?.initialStats?.size ?? 40) / 2;
        const reach = segment.radius + enemyRadius;

        if (dx * dx + dz * dz > reach * reach) continue;

        const enemyComponent = enemy.metadata?.enemyIAComponent;
        if (enemyComponent && typeof enemyComponent.takedmg === "function") {
            enemyComponent.takedmg(segment.damage, true);
        }
    }
}
