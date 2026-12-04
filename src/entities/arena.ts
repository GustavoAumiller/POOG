import { Vector4 } from "@babylonjs/core/Maths/math.vector";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import type { Scene } from "@babylonjs/core/scene";
import { createGroundTexture, createWallTexture, createObstacleTexture } from "./textures";

export const ARENA = {
    half: 2000,        // arena de 4000 x 4000 (o interior vai de -half a +half)
    wallHeight: 250,
    wallThickness: 200,
    floorY: -50,       // mesma convenção do robô: chão em y = -50
    tile: 400,         // tamanho (em unidades) que uma repetição de textura cobre
};

export interface Block { x: number; z: number; w: number; d: number; h?: number }

// Edite à vontade: x/z = centro, w = largura (eixo X), d = profundidade (eixo Z).
// Mantenha vãos de pelo menos ~500 entre blocos para o goblin (400) passar.
export const OBSTACLES: Block[] = [
    { x: -900, z: 600,   w: 900, d: 100 },
    { x: 900,  z: -600,  w: 900, d: 100 },
    { x: 0,    z: 1200,  w: 100, d: 600 },
    { x: 0,    z: -1200, w: 100, d: 600 },
    { x: -1300, z: -900, w: 100, d: 700 },
    { x: 1300, z: 900,   w: 100, d: 700 },
    { x: -600, z: -500,  w: 200, d: 200, h: 180 },
    { x: 600,  z: 500,   w: 200, d: 200, h: 180 },
];

interface Box2D { minX: number; maxX: number; minZ: number; maxZ: number }
const colliders: Box2D[] = [];

/** Consultas 2D usadas por projéteis e pelo spawner de inimigos. */
export const Arena = {
    hitsWall(x: number, z: number, pad = 0): boolean {
        if (Math.abs(x) > ARENA.half - pad || Math.abs(z) > ARENA.half - pad) return true;
        return colliders.some((c) =>
            x > c.minX - pad && x < c.maxX + pad && z > c.minZ - pad && z < c.maxZ + pad);
    },

    isFree(x: number, z: number, radius: number): boolean {
        return !Arena.hitsWall(x, z, radius);
    },

    /** Sorteia um ponto livre entre minDist e maxDist de (cx, cz). */
    randomSpawn(cx: number, cz: number, minDist: number, maxDist: number, radius: number) {
        for (let i = 0; i < 30; i++) {
            const angle = Math.random() * Math.PI * 2;
            const dist = minDist + Math.random() * (maxDist - minDist);
            const x = cx + Math.cos(angle) * dist;
            const z = cz + Math.sin(angle) * dist;
            if (Arena.isFree(x, z, radius + 20)) return { x, z };
        }
        return null;
    },
};

function addBlock(scene: Scene, name: string, b: Block, mat: StandardMaterial): Mesh {
    const h = b.h ?? ARENA.wallHeight;
    // Densidade uniforme: uma repetição da textura vale "h" unidades nos dois eixos,
    // então a textura não estica e as faixas ficam exatamente no topo e na base do bloco.
    // Nas faces laterais v vai de 0 a 1 (uma altura completa), ou seja, faixas em cima e embaixo.
    const side = (len: number) => new Vector4(0, 0, len / h, 1);
    const top = new Vector4(0, 0, b.w / h, b.d / h);
    // Ordem das faces da caixa do Babylon: trás, frente, direita, esquerda, topo, base.
    const mesh = MeshBuilder.CreateBox(name, {
        width: b.w, height: h, depth: b.d,
        faceUV: [side(b.w), side(b.w), side(b.d), side(b.d), top, top],
    }, scene);
    mesh.position.set(b.x, ARENA.floorY + h / 2, b.z);
    mesh.material = mat;
    mesh.checkCollisions = true;
    mesh.isPickable = false;
    mesh.receiveShadows = true;
    colliders.push({
        minX: b.x - b.w / 2, maxX: b.x + b.w / 2,
        minZ: b.z - b.d / 2, maxZ: b.z + b.d / 2,
    });
    return mesh;
}

function material(scene: Scene, name: string, tex: StandardMaterial["diffuseTexture"]): StandardMaterial {
    const mat = new StandardMaterial(name, scene);
    mat.diffuseTexture = tex;
    mat.specularColor.set(0.05, 0.05, 0.05);
    return mat;
}

/** Cria piso, paredes externas e obstáculos. Retorna a função de limpeza. */
export function createArena(scene: Scene): () => void {
    scene.collisionsEnabled = true;
    colliders.length = 0;

    // Colisores de sobra do editor (ex.: "box Collider", 100x100x100 na origem, invisível).
    // Eles bloqueiam o jogador no spawn e fazem ele deslizar sempre para o mesmo lado.
    // Os limites reais da arena são as paredes e obstáculos criados abaixo.
    for (const m of scene.meshes) {
        if (m.metadata?.isCollisionMesh) m.checkCollisions = false;
    }

    // Esconde o plano antigo. Não use setEnabled(false): o EnemySpawner pode estar
    // anexado a essa malha e os scripts parariam de rodar.
    const oldGround = scene.meshes.find((m) => /ground|floor|chao|ch[ãa]o/i.test(m.name));
    if (oldGround) oldGround.isVisible = false;

    const size = ARENA.half * 2;
    const meshes: Mesh[] = [];
    const materials: StandardMaterial[] = [];

    const floorMat = material(scene, "arena-floor-mat", createGroundTexture(scene, size / 800));
    const floor = MeshBuilder.CreateGround("arena-floor", { width: size, height: size }, scene);
    floor.position.y = ARENA.floorY;
    floor.material = floorMat;
    floor.receiveShadows = true;
    floor.isPickable = false;
    meshes.push(floor);
    materials.push(floorMat);

    const wallMat = material(scene, "arena-wall-mat", createWallTexture(scene));
    const obstacleMat = material(scene, "arena-obstacle-mat", createObstacleTexture(scene));
    materials.push(wallMat, obstacleMat);

    // Paredes externas: ficam fora do interior [-half, +half].
    const t = ARENA.wallThickness;
    const edge = ARENA.half + t / 2;
    const outer: Block[] = [
        { x: 0, z: -edge, w: size + 2 * t, d: t },
        { x: 0, z: edge,  w: size + 2 * t, d: t },
        { x: -edge, z: 0, w: t, d: size },
        { x: edge,  z: 0, w: t, d: size },
    ];
    outer.forEach((b, i) => meshes.push(addBlock(scene, `arena-wall-${i}`, b, wallMat)));
    OBSTACLES.forEach((b, i) => meshes.push(addBlock(scene, `arena-obstacle-${i}`, b, obstacleMat)));

    // Sombras: mesmas luzes que já projetam sombra na cena.
    for (const light of scene.lights) {
        const shadows = light.getShadowGenerator();
        if (shadows instanceof ShadowGenerator) {
            for (const m of meshes) if (m !== floor) shadows.addShadowCaster(m, false);
        }
    }

    return () => {
        colliders.length = 0;
        meshes.forEach((m) => m.dispose());
        materials.forEach((m) => m.dispose(true, true));
    };
}