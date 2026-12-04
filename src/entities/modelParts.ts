import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Quaternion } from "@babylonjs/core/Maths/math.vector";
import { PBRMaterial } from "@babylonjs/core/Materials/PBR/pbrMaterial";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";

export type Vec3 = [number, number, number];

/** Rotação que deita um cilindro (eixo Y) para apontar para +Z, a frente dos modelos. */
export const FORWARD: Vec3 = [Math.PI / 2, 0, 0];
/** Rotação que deita um cilindro para o eixo X (articulações de joelho e cotovelo). */
export const SIDEWAYS: Vec3 = [0, 0, Math.PI / 2];

export interface ModelMaterialOptions {
    metallic?: number;
    roughness?: number;
    /** Cor de luz pura (neon): não recebe iluminação. */
    emissive?: boolean;
    /** Brilho extra mantendo a iluminação (0 a 1). */
    glow?: number;
    alpha?: number;
}

// Materiais compartilhados por cena: todos os inimigos e tiros do mesmo tipo usam os mesmos.
const materialCache = new WeakMap<Scene, Map<string, PBRMaterial>>();

export function getModelMaterial(scene: Scene, key: string, hex: string, options: ModelMaterialOptions = {}): PBRMaterial {
    let cache = materialCache.get(scene);
    if (!cache) {
        cache = new Map();
        materialCache.set(scene, cache);
    }

    const cached = cache.get(key);
    if (cached) return cached;

    const material = new PBRMaterial(`model-${key}`, scene);
    const color = Color3.FromHexString(hex).toLinearSpace();
    material.albedoColor = color;
    material.metallic = options.metallic ?? 0.15;
    material.roughness = options.roughness ?? 0.65;

    if (options.emissive) {
        material.emissiveColor = color;
        material.unlit = true;
    }
    if (options.glow) {
        material.emissiveColor = color.scale(options.glow);
    }
    if (options.alpha !== undefined && options.alpha < 1) {
        material.alpha = options.alpha;
        material.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
        material.backFaceCulling = false;
    }

    cache.set(key, material);
    material.onDisposeObservable.addOnce(() => cache?.delete(key));
    return material;
}

interface CylinderOptions {
    top?: number;
    bottom?: number;
    tessellation?: number;
}

/** Monta modelos com primitivas, no mesmo padrão do PlayerModel (robô). */
export class ModelParts {
    public readonly parts: Mesh[] = [];
    public readonly pivots: TransformNode[] = [];

    public constructor(private readonly scene: Scene, private readonly prefix: string) {}

    public pivot(name: string, parent: TransformNode, x = 0, y = 0, z = 0): TransformNode {
        const node = new TransformNode(`${this.prefix}-${name}`, this.scene);
        node.parent = parent;
        node.position.set(x, y, z);
        this.pivots.push(node);
        return node;
    }

    public box(name: string, parent: TransformNode, size: Vec3, position: Vec3, material: PBRMaterial, rotation?: Vec3): Mesh {
        const mesh = MeshBuilder.CreateBox(`${this.prefix}-${name}`, {
            width: size[0], height: size[1], depth: size[2],
        }, this.scene);
        return this.finishPart(mesh, parent, position, material, rotation);
    }

    public cylinder(
        name: string,
        parent: TransformNode,
        height: number,
        diameter: number,
        position: Vec3,
        material: PBRMaterial,
        rotation?: Vec3,
        options: CylinderOptions = {},
    ): Mesh {
        const mesh = MeshBuilder.CreateCylinder(`${this.prefix}-${name}`, {
            height,
            diameterTop: options.top ?? diameter,
            diameterBottom: options.bottom ?? diameter,
            tessellation: options.tessellation ?? 8,
        }, this.scene);
        return this.finishPart(mesh, parent, position, material, rotation);
    }

    public sphere(name: string, parent: TransformNode, diameter: number, position: Vec3, material: PBRMaterial, scale?: Vec3, segments = 8): Mesh {
        const mesh = MeshBuilder.CreateSphere(`${this.prefix}-${name}`, { diameter, segments }, this.scene);
        if (scale) mesh.scaling.set(scale[0], scale[1], scale[2]);
        return this.finishPart(mesh, parent, position, material);
    }

    /** Aplica uma rotação exata (quaternion) vinda do Babylon Editor. */
    public static setQuaternion(mesh: TransformNode, q: [number, number, number, number]): void {
        mesh.rotationQuaternion = new Quaternion(q[0], q[1], q[2], q[3]);
    }

    private finishPart(mesh: Mesh, parent: TransformNode, position: Vec3, material: PBRMaterial, rotation?: Vec3): Mesh {
        mesh.parent = parent;
        mesh.position.set(position[0], position[1], position[2]);
        if (rotation) mesh.rotation.set(rotation[0], rotation[1], rotation[2]);
        mesh.material = material;
        mesh.isPickable = false;
        mesh.checkCollisions = false;
        mesh.receiveShadows = true;
        this.parts.push(mesh);
        return mesh;
    }

    /** Une as peças de mesmo material dentro de cada pivô (menos draw calls), como no robô. */
    public mergeAllPivots(extraParents: TransformNode[] = []): void {
        for (const parent of [...extraParents, ...this.pivots]) this.mergePartsByMaterial(parent);
    }

    /**
     * Une todas as peças de cada pivô numa malha só, com várias cores (submateriais).
     * Usado nos moldes dos inimigos: menos malhas por inimigo = menos trabalho por frame.
     */
    public mergeEachPivotIntoOneMesh(extraParents: TransformNode[] = []): void {
        for (const parent of [...extraParents, ...this.pivots]) {
            const meshes = this.parts.filter(part => part.parent === parent);
            if (meshes.length < 2) continue;

            parent.computeWorldMatrix(true);
            for (const mesh of meshes) {
                mesh.computeWorldMatrix(true);
                mesh.setParent(null);
            }

            const merged = Mesh.MergeMeshes(meshes, true, true, undefined, false, true);
            if (!merged) {
                for (const mesh of meshes) {
                    if (!mesh.isDisposed()) mesh.setParent(parent);
                }
                continue;
            }

            merged.name = `${this.prefix}-merged-${parent.name}`;
            merged.setParent(parent);
            merged.isPickable = false;
            merged.checkCollisions = false;
            merged.receiveShadows = true;

            const removed = new Set(meshes);
            const remaining = this.parts.filter(part => !removed.has(part));
            this.parts.splice(0, this.parts.length, ...remaining, merged);
        }
    }

    public mergePartsByMaterial(parent: TransformNode): void {
        const groups = new Map<PBRMaterial, Mesh[]>();

        for (const part of this.parts) {
            if (part.parent !== parent || !(part.material instanceof PBRMaterial)) continue;
            const group = groups.get(part.material) ?? [];
            group.push(part);
            groups.set(part.material, group);
        }

        const removedParts = new Set<Mesh>();
        const mergedParts: Mesh[] = [];

        for (const [material, meshes] of groups) {
            if (meshes.length < 2) continue;

            // Atualiza as matrizes antes de preservar os transforms.
            parent.computeWorldMatrix(true);
            for (const mesh of meshes) {
                mesh.computeWorldMatrix(true);
                mesh.setParent(null);
            }

            const merged = Mesh.MergeMeshes(meshes, true, true);
            if (!merged) {
                // Restaura a hierarquia caso a união falhe.
                for (const mesh of meshes) {
                    if (!mesh.isDisposed()) mesh.setParent(parent);
                }
                continue;
            }

            merged.name = `${this.prefix}-merged-${parent.name}-${mergedParts.length}`;
            merged.setParent(parent);
            merged.material = material;
            merged.isPickable = false;
            merged.checkCollisions = false;
            merged.receiveShadows = true;

            for (const mesh of meshes) removedParts.add(mesh);
            mergedParts.push(merged);
        }

        const remainingParts = this.parts.filter(part => !removedParts.has(part));
        this.parts.splice(0, this.parts.length, ...remainingParts, ...mergedParts);
    }
}
