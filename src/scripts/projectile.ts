
import {
    Mesh,
    MeshBuilder,
    Scene,
    Vector3,
    StandardMaterial,
    Color3,
    AbstractMesh,
} from "@babylonjs/core";

import { getWeapon } from "../entities/guns";
import { createBulletBase } from "../entities/bulletModel";
import { Arena } from "../entities/arena";
import { forkEfficiency, lifeDamageMultiplier, plasmaTrailDuration, plasmaTrailFraction } from "../entities/specials";
import { dropTrailSegment, TRAIL_SIZE_RATIO, TRAIL_SPACING, updateTrail } from "./plasmaTrail";
type ProjectileGrid = {
    cells: Map<string, AbstractMesh[]>;
    buckets: AbstractMesh[][];
    usedBuckets: number;
};

// Tempo extra de vida que cada salto do ricochete ganha (a bala pode ter que percorrer a arena).
const BOUNCE_LIFE_SECONDS = 2;

// Bifurcação: ângulo de cada bala bifurcada em relação à direção do tiro.
const FORK_ANGLE_DEG = 25;

export class Projectile {
    private speed = 300;
    private lifeTime = 2;
    private elapsed = 0;

    private direction: Vector3;
    private damage: number;
    private radius: number;

    // Penetração = vida: quantos inimigos o projétil ainda pode atingir antes de sumir.
    public hitsLeft = 1;

    // Ricochete (só a arma inicial): saltos restantes e dano de cada salto.
    public bouncesLeft = 0;
    public bounceDamage = 0;
    // Inimigo que acabou de ser atingido: a bala não o acerta de novo logo após o salto.
    private skipEnemyId = -1;

    // Bifurcação (escopeta, especiais): camadas restantes, dano de cada bala bifurcada e malha-base.
    public forkLayersLeft = 0;
    public forkDamage = 0;
    public sourceBase?: Mesh;

    // Rastro (canhão de plasma, especiais): dano de cada tick, duração e distância desde o último segmento.
    public trailTickDamage = 0;
    public trailDuration = 0;
    private trailDistance = 0;

    // Balas bifurcadas nascem durante a atualização; entram na lista ao fim do quadro.
    private static pendingForks: Projectile[] = [];

    private hitEnemies: Set<number> = new Set();

    // Pools e caches separados por cena.
    private static projectilePools = new WeakMap<
        Scene,
        Map<string, AbstractMesh[]>
    >();

    private static projectileBases = new WeakMap<
        Scene,
        Map<string, Mesh>
    >();

    private static materialCache = new WeakMap<
        Scene,
        Map<string, StandardMaterial>
    >();

    private static projectileGrids = new WeakMap<
        Scene,
        ProjectileGrid
    >();

    // =========================================================
    // GRADE ESPACIAL
    // =========================================================

    private static getOrCreateGrid(scene: Scene): ProjectileGrid {
        let grid = this.projectileGrids.get(scene);

        if (!grid) {
            grid = {
                cells: new Map(),
                buckets: [],
                usedBuckets: 0,
            };

            this.projectileGrids.set(scene, grid);
        }

        return grid;
    }

    // =========================================================
    // POOL DE MALHAS
    // =========================================================

    private static getOrCreatePool(
        scene: Scene,
        meshKey: string
    ): AbstractMesh[] {
        let pools = this.projectilePools.get(scene);

        if (!pools) {
            pools = new Map();
            this.projectilePools.set(scene, pools);
        }

        let pool = pools.get(meshKey);

        if (!pool) {
            pool = [];
            pools.set(meshKey, pool);
        }

        return pool;
    }

    private static acquireMesh(
        scene: Scene,
        base: Mesh,
        meshKey: string,
        position: Vector3
    ): AbstractMesh {
        const pool = this.getOrCreatePool(scene, meshKey);

        let mesh = pool.pop();

        if (!mesh || mesh.isDisposed()) {
            mesh = base.createInstance("Projectile");
        }

        mesh.position.copyFrom(position);
        mesh.setEnabled(true);

        return mesh;
    }

    private releaseMesh(): void {
        if (this.mesh.isDisposed()) return;

        this.mesh.setEnabled(false);

        const pool = Projectile.getOrCreatePool(
            this.mesh.getScene(),
            this.poolKey
        );

        pool.push(this.mesh);
    }

    // =========================================================
    // CACHE DE MATERIAIS
    // =========================================================

    private static getOrCreateMaterial(
        scene: Scene,
        weaponId: string,
        color: Color3
    ): StandardMaterial {
        let materials = this.materialCache.get(scene);

        if (!materials) {
            materials = new Map();
            this.materialCache.set(scene, materials);
        }

        let material = materials.get(weaponId);

        if (!material) {
            material = new StandardMaterial(
                `mat_projectile_${weaponId}`,
                scene
            );

            material.diffuseColor = new Color3(0, 0, 0);
            material.emissiveColor = color;
            material.disableLighting = true;

            materials.set(weaponId, material);
        }

        return material;
    }

    // =========================================================
    // CONSTRUTOR
    // =========================================================

    public constructor(
        public mesh: AbstractMesh,
        direction: Vector3,
        damage: number,
        radius: number,
        private poolKey: string
    ) {
        this.direction = direction.normalizeToNew();
        this.damage = damage;
        this.radius = radius;
    }

    // =========================================================
    // ATUALIZAÇÃO COM GRADE ESPACIAL
    // =========================================================

    private updateFromGrid(
        grid: Map<string, AbstractMesh[]>,
        cellSize: number,
        searchRadius: number,
        dt: number,
        allEnemies: AbstractMesh[]
    ): boolean {
        if (this.mesh.isDisposed()) return false;

        // Atualiza a posição sem criar um novo Vector3.
        const movement = this.speed * dt;

        this.mesh.position.x += this.direction.x * movement;
        this.mesh.position.y += this.direction.y * movement;
        this.mesh.position.z += this.direction.z * movement;

        const position = this.mesh.position;

        // Projétil bateu em parede ou obstáculo da arena.
        if (Arena.hitsWall(position.x, position.z)) {
            this.releaseMesh();
            return false;
        }

        // Rastro do canhão de plasma: um segmento a cada TRAIL_SPACING unidades percorridas.
        if (this.trailTickDamage > 0) {
            this.trailDistance += movement;
            if (this.trailDistance >= TRAIL_SPACING) {
                this.trailDistance = 0;
                dropTrailSegment(
                    this.mesh.getScene(),
                    position.x,
                    position.z,
                    this.trailTickDamage,
                    this.trailDuration,
                    this.radius * TRAIL_SIZE_RATIO
                );
            }
        }

        const minX = Math.floor(
            (position.x - searchRadius) / cellSize
        );

        const maxX = Math.floor(
            (position.x + searchRadius) / cellSize
        );

        const minZ = Math.floor(
            (position.z - searchRadius) / cellSize
        );

        const maxZ = Math.floor(
            (position.z + searchRadius) / cellSize
        );

        let hitThisFrame = false;

        // Consulta somente as células próximas.
        for (let x = minX; x <= maxX && !hitThisFrame; x++) {
            for (let z = minZ; z <= maxZ; z++) {
                const cell = grid.get(`${x},${z}`);

                if (!cell) continue;

                const collision = this.checkEnemyCollisions(cell, allEnemies);

                // O projétil foi consumido.
                if (collision === 1) {
                    return false;
                }

                // O projétil perfurou um inimigo.
                // Interrompe a busca até o próximo quadro.
                if (collision === -1) {
                    hitThisFrame = true;
                    break;
                }
            }
        }

        this.elapsed += dt;

        if (this.elapsed >= this.lifeTime) {
            this.releaseMesh();
            return false;
        }

        return true;
    }

    // =========================================================
    // ATUALIZAÇÃO GERAL DOS PROJÉTEIS
    // =========================================================

    public static updateAll(
        projectiles: Projectile[],
        enemies: AbstractMesh[]
    ): Projectile[] {
        const cellSize = 125;
        let largestEnemyRadius = 0;

        // Encontra o primeiro projétil ainda válido para identificar a cena.
        let scene: Scene | null = null;

        for (const projectile of projectiles) {
            if (!projectile.mesh.isDisposed()) {
                scene = projectile.mesh.getScene();
                break;
            }
        }

        // Remove referências a projéteis já descartados.
        if (!scene) {
            projectiles.length = 0;
            return projectiles;
        }

        const grid = this.getOrCreateGrid(scene);

        // Reutiliza as estruturas da grade do quadro anterior.
        grid.cells.clear();
        grid.usedBuckets = 0;

        for (const bucket of grid.buckets) {
            bucket.length = 0;
        }

        // Distribui os inimigos pelas células.
        for (const enemy of enemies) {
            if (enemy.isDisposed()) continue;
            largestEnemyRadius = Math.max(largestEnemyRadius, (enemy.metadata?.initialStats?.size ?? 40) / 2);

            const cellX = Math.floor(
                enemy.position.x / cellSize
            );

            const cellZ = Math.floor(
                enemy.position.z / cellSize
            );

            const key = `${cellX},${cellZ}`;

            let cell = grid.cells.get(key);

            if (!cell) {
                cell = grid.buckets[grid.usedBuckets];

                if (!cell) {
                    cell = [];
                    grid.buckets.push(cell);
                }

                grid.usedBuckets++;
                grid.cells.set(key, cell);
            }

            cell.push(enemy);
        }

        // O delta time é calculado uma única vez por quadro.
        const dt = scene.getEngine().getDeltaTime() / 1000;

        // Compacta a própria lista, sem criar outro array.
        let writeIndex = 0;

        for (
            let readIndex = 0;
            readIndex < projectiles.length;
            readIndex++
        ) {
            const projectile = projectiles[readIndex];

            if (projectile.mesh.isDisposed()) continue;

            if (
                projectile.updateFromGrid(
                    grid.cells,
                    cellSize,
                    Math.max(250, largestEnemyRadius + projectile.radius),
                    dt,
                    enemies
                )
            ) {
                projectiles[writeIndex++] = projectile;
            }
        }

        projectiles.length = writeIndex;

        // Balas bifurcadas nascidas neste quadro entram na lista.
        for (const fork of Projectile.pendingForks) projectiles.push(fork);
        Projectile.pendingForks.length = 0;

        // Segmentos de rastro (canhão de plasma): dano periódico nos inimigos em cima deles.
        updateTrail(scene.getEngine().getDeltaTime() / 1000, enemies);

        return projectiles;
    }

    // =========================================================
    // CRIAÇÃO DOS PROJÉTEIS
    // =========================================================

    public static createSpread(
        scene: Scene,
        posicaoInicial: Vector3,
        direction: Vector3,
        weaponId: string = "default"
    ): Projectile[] {
        const playerMesh = scene.meshes.find(
            mesh => mesh.metadata?.playerComponent
        );

        const playerStats =
            playerMesh?.metadata?.playerComponent?.statsP;

        const weapon = getWeapon(weaponId);

        let count = weapon.projectileCount;
        let pierce = weapon.pierceCount;
        let spread = weapon.spreadAngle;
        let diameter = weapon.diameter;

        // Bônus da shotgun.
        if (weaponId === "shotgun") {
            count += playerStats?.shotgunBonusProjectiles ?? 0;
            spread += playerStats?.shotgunBonusSpread ?? 0;
        }

        // Bônus da metralhadora (especiais): mais projéteis e dispersão.
        if (weaponId === "fast_gun") {
            count += playerStats?.fastGunBonusProjectiles ?? 0;
            spread += playerStats?.fastGunBonusSpread ?? 0;
        }

        // Bônus do canhão de plasma.
        if (weaponId === "plasma_cannon") {
            pierce += playerStats?.plasmaBonusPierce ?? 0;
            diameter += playerStats?.plasmaBonusSize ?? 0;
        }


        const meshKey = `${weaponId}_${diameter}`;

        // Recupera ou cria o cache de malhas da cena.
        let bases = this.projectileBases.get(scene);

        if (!bases) {
            bases = new Map();
            this.projectileBases.set(scene, bases);
        }

        let base = bases.get(meshKey);

        // Cria a malha-base somente quando necessário.
        if (!base || base.isDisposed()) {
            // Modelo da bala (pistola, sniper, metralhadora ou shotgun);
            // se a arma não tiver modelo, usa a esfera de antes.
            const modelBase = createBulletBase(scene, weaponId, diameter);

            if (modelBase) {
                base = modelBase;
            } else {
                base = MeshBuilder.CreateSphere(
                    `ProjectileBase_${meshKey}`,
                    { diameter },
                    scene
                );

                base.material = this.getOrCreateMaterial(
                    scene,
                    weaponId,
                    weapon.color
                );
            }

            base.setEnabled(false);
            base.isPickable = false;
            base.doNotSyncBoundingInfo = true;

            bases.set(meshKey, base);
        }

        // Dano = base da arma * multiplicador de upgrades da arma * multiplicador global do jogador.
        // Sem arredondamento: as armas têm danos pequenos e o floor distorcia o balanceamento.
        const damageMultiplier = playerStats?.damageMultipliers?.[weaponId] ?? 1;
        // Multiplicador da vida (especiais): afeta o dano total, então vale para os upgrades já pegos.
        const lifeMultiplier = lifeDamageMultiplier(playerStats?.lifeUpgrades ?? 0);
        const finalDamage =
            weapon.baseDamage *
            damageMultiplier *
            lifeMultiplier *
            (playerStats?.dmg ?? 1);

        const projectiles: Projectile[] = [];

        for (let i = 0; i < count; i++) {
            const angleOffset =
                count === 1
                    ? 0
                    : -spread / 2 +
                      (spread / (count - 1)) * i;

            const radians = (angleOffset * Math.PI) / 180;

            const cos = Math.cos(radians);
            const sin = Math.sin(radians);

            const spreadDir = new Vector3(
                direction.x * cos - direction.z * sin,
                direction.y,
                direction.x * sin + direction.z * cos
            );

            const projectileMesh = this.acquireMesh(
                scene,
                base,
                meshKey,
                posicaoInicial
            );

            // A ponta do modelo (+Z) aponta para onde o tiro vai.
            projectileMesh.lookAt(projectileMesh.position.add(spreadDir));

            const projectile = new Projectile(
                projectileMesh,
                spreadDir,
                finalDamage,
                diameter / 2,
                meshKey
            );

            // Sem perfuração o projétil atinge 1 inimigo e some.
            projectile.hitsLeft = Math.max(1, pierce);

            // Bifurcação da escopeta (especiais): a bala se divide ao atingir inimigos, em camadas.
            if (weaponId === "shotgun" && playerStats?.shotgunForkUpgrades) {
                projectile.forkLayersLeft = playerStats.shotgunForkUpgrades;
                projectile.forkDamage = finalDamage * forkEfficiency(playerStats.shotgunForkUpgrades);
                projectile.sourceBase = base;
            }

            // Rastro do canhão de plasma (especiais): deixa segmentos de dano pelo caminho.
            if (weaponId === "plasma_cannon" && playerStats?.plasmaTrailUpgrades) {
                projectile.trailTickDamage = finalDamage * plasmaTrailFraction(playerStats.plasmaTrailUpgrades);
                projectile.trailDuration = plasmaTrailDuration(playerStats.plasmaTrailUpgrades);
            }

            // Ricochete (só a arma inicial): cada salto causa a eficiência do ricochete sobre o dano inicial.
            if (weaponId === "default" && playerStats?.ricochetCount) {
                projectile.bouncesLeft = playerStats.ricochetCount;
                projectile.bounceDamage = finalDamage * playerStats.ricochetEfficiency;
            }

            // Projéteis perfurantes não expiram por tempo: somem só ao bater em parede
            // (a arena inteira é fechada, então sempre chegam a uma) ou ao esgotar a penetração.
            if (pierce > 0) {
                projectile.lifeTime = Infinity;
            }

            projectiles.push(projectile);
        }

        return projectiles;
    }

    public static create(
        scene: Scene,
        posicaoInicial: Vector3,
        direction: Vector3,
        weaponId: string = "default"
    ): Projectile {
        return Projectile.createSpread(
            scene,
            posicaoInicial,
            direction,
            weaponId
        )[0];
    }

    // =========================================================
    // COLISÃO COM INIMIGOS
    // =========================================================

    /** Inimigo mais próximo de `from`, excluindo `except`. */
    private static nearestEnemyExcept(
        from: Vector3,
        except: AbstractMesh,
        enemies: AbstractMesh[]
    ): AbstractMesh | null {
        let best: AbstractMesh | null = null;
        let bestDistanceSquared = Infinity;

        for (const enemy of enemies) {
            if (enemy === except || enemy.isDisposed()) continue;

            const dx = enemy.position.x - from.x;
            const dz = enemy.position.z - from.z;
            const distanceSquared = dx * dx + dz * dz;

            if (distanceSquared < bestDistanceSquared) {
                bestDistanceSquared = distanceSquared;
                best = enemy;
            }
        }

        return best;
    }

    /** Divide a bala em duas, que seguem para além do inimigo (cada uma com uma camada a menos). */
    private spawnForks(enemy: AbstractMesh): void {
        if (!this.sourceBase) return;

        const scene = this.mesh.getScene();
        // Seguem para além do inimigo, na direção do tiro (não de volta ao atirador).
        const forwardX = this.direction.x;
        const forwardZ = this.direction.z;

        for (const sign of [-1, 1]) {
            const radians = (sign * FORK_ANGLE_DEG * Math.PI) / 180;
            const cos = Math.cos(radians);
            const sin = Math.sin(radians);

            const dir = new Vector3(
                forwardX * cos - forwardZ * sin,
                this.direction.y,
                forwardX * sin + forwardZ * cos
            );

            const mesh = Projectile.acquireMesh(scene, this.sourceBase, this.poolKey, this.mesh.position);
            mesh.lookAt(mesh.position.add(dir));

            const fork = new Projectile(mesh, dir, this.forkDamage, this.radius, this.poolKey);
            fork.sourceBase = this.sourceBase;
            fork.forkDamage = this.forkDamage;
            fork.forkLayersLeft = this.forkLayersLeft - 1;
            fork.hitsLeft = 1;
            // Nasce em cima do inimigo atingido: não pode acertá-lo de novo logo de cara.
            fork.skipEnemyId = enemy.uniqueId;

            Projectile.pendingForks.push(fork);
        }
    }

    /** Muda a direção (horizontal) da bala para apontar para o alvo. */
    private aimAt(target: AbstractMesh): void {
        const dx = target.position.x - this.mesh.position.x;
        const dz = target.position.z - this.mesh.position.z;
        const length = Math.hypot(dx, dz) || 1;

        this.direction.set(dx / length, 0, dz / length);
        this.mesh.lookAt(this.mesh.position.add(this.direction));
    }

    private checkEnemyCollisions(
        enemies: AbstractMesh[],
        allEnemies: AbstractMesh[]
    ): -1 | 0 | 1 {
        for (const enemy of enemies) {
            if (enemy.isDisposed()) continue;

            if (this.hitEnemies.has(enemy.uniqueId)) continue;

            // Depois de um salto, a bala não acerta de novo o inimigo que acabou de atingir.
            if (enemy.uniqueId === this.skipEnemyId) continue;

            const dx = this.mesh.position.x - enemy.position.x;
            const dz = this.mesh.position.z - enemy.position.z;

            const distanceSquared = dx * dx + dz * dz;

            const enemyRadius =
                (enemy.metadata?.initialStats?.size ?? 40) / 2;

            const radius = enemyRadius + this.radius;

            if (distanceSquared > radius * radius) continue;

            this.hitEnemies.add(enemy.uniqueId);
            this.skipEnemyId = -1;

            const enemyComponent =
                enemy.metadata?.enemyIAComponent;

            if (
                enemyComponent &&
                typeof enemyComponent.takedmg === "function"
            ) {
                enemyComponent.takedmg(this.damage, true);
            }

            // Bifurcação (especiais): a bala se divide em duas e o projétil original some.
            if (this.forkLayersLeft > 0) {
                this.spawnForks(enemy);
                this.releaseMesh();
                return 1;
            }

            // Ricochete: em vez de sumir, a bala muda de direção para o inimigo mais próximo
            // (diferente deste). Paredes continuam encerrando o projétil.
            if (this.bouncesLeft > 0) {
                const next = Projectile.nearestEnemyExcept(this.mesh.position, enemy, allEnemies);

                if (next) {
                    this.bouncesLeft--;
                    this.damage = this.bounceDamage;
                    this.skipEnemyId = enemy.uniqueId;
                    this.hitEnemies.clear();
                    this.lifeTime = this.elapsed + BOUNCE_LIFE_SECONDS;
                    this.aimAt(next);
                    return -1;
                }
            }

            // Cada inimigo atingido consome 1 de penetração; sem penetração restante, o projétil some.
            this.hitsLeft--;
            if (this.hitsLeft > 0) {
                return -1;
            }

            // Sem perfuração: devolve a malha ao pool.
            this.releaseMesh();

            return 1;
        }

        return 0;
    }

    // =========================================================
    // ATUALIZAÇÃO INDIVIDUAL
    // =========================================================

    public update(enemies: AbstractMesh[]): boolean {
        if (this.mesh.isDisposed()) return false;

        const dt =
            this.mesh.getScene().getEngine().getDeltaTime() / 1000;

        const movement = this.speed * dt;

        this.mesh.position.x += this.direction.x * movement;
        this.mesh.position.y += this.direction.y * movement;
        this.mesh.position.z += this.direction.z * movement;

        // Projétil bateu em parede ou obstáculo da arena
        if (Arena.hitsWall(this.mesh.position.x, this.mesh.position.z)) {
            this.releaseMesh();
            return false;
        }

        if (this.checkEnemyCollisions(enemies, enemies) === 1) {
            return false;
        }

        this.elapsed += dt;

        if (this.elapsed >= this.lifeTime) {
            this.releaseMesh();
            return false;
        }

        return true;
    }
}
