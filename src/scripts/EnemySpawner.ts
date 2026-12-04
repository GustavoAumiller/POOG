import { Mesh, MeshBuilder } from "@babylonjs/core/Meshes";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { IScript, applyScriptOnObject } from "babylonjs-editor-tools";
import EnemyIA from "./EnemyIA";
import { ENEMIES, ENEMY_COLLISION_GROUPS, EnemyStats } from "../entities/enemy";
import { GameState } from "../gameState";
import { getEnemyMaterial } from "../entities/textures";
import { EnemyModel } from "../entities/enemyModel";
import { Arena, ARENA } from "../entities/arena";
import { BOSS, BossHealth, getBossEncounters, getBossStats } from "../entities/boss";

// Tempo de partida em que cada tipo passa a aparecer: slimes no início, goblins aos 2 min, orcs aos 5 min.
const ENEMY_UNLOCK_MS: { [type in keyof typeof ENEMIES]: number } = {
    slime: 0,
    goblin: 2 * 60000,
    orc: 5 * 60000,
};
export default class EnemySpawner implements IScript {

    // Intervalo entre spawns: começa em 3s e encurta com o tempo de partida, até o mínimo.
    private readonly baseSpawnInterval = 3000;
    private readonly minSpawnInterval = 500;
    private readonly spawnRampPerMinute = 2.0;
    private timeSinceLastSpawn = 0;
    private minSpawnRadius = 500;
    private maxSpawnRadius = 1000;
    // Limite de inimigos vivos: evita queda de FPS com o passar do tempo.
    private maxAliveEnemies = 200;
    public static enemies: Mesh[] = [];
    private gameTime = 0;
    private bossMesh: Mesh | null = null;


    public constructor(public mesh: Mesh) {}

    // A lista é estática: limpa ao iniciar e ao parar para não sobrar inimigo de uma cena antiga.
    public onStart(): void {
        EnemySpawner.enemies.length = 0;
    }

    public onStop(): void {
        this.bossMesh?.dispose();
        this.bossMesh = null;
        getBossEncounters(this.mesh.getScene()).reset();
        EnemySpawner.enemies.length = 0;
    }

    public onUpdate(): void {
        if (GameState.isPaused || GameState.isGameOver) return;

        const dt = this.mesh.getScene().getEngine().getDeltaTime();

        this.timeSinceLastSpawn += dt;
        this.gameTime += dt;

        const encounters = getBossEncounters(this.mesh.getScene());
        const bossLevel = encounters.advance(dt);
        if (bossLevel !== null) this.spawnBoss(bossLevel);

        if (this.timeSinceLastSpawn >= this.currentSpawnInterval()) {
            this.timeSinceLastSpawn = 0;
            if (EnemySpawner.enemies.length < this.maxAliveEnemies) {
                this.spawnEnemy();
            }
        }
    }

    private getEnemyMultiplier() {
        // Escalonamento por minuto de partida. Vida e velocidade crescem devagar: o que
        // acompanha o jogador é o dano ganho com os upgrados.
        const minutes = this.gameTime / 60000;

        return {
            hp: Math.pow(2, minutes), // composto: +100% por minuto
            xp: Math.pow(6, minutes), // composto: +500% por minuto (taxa de teste, 10x a anterior de 50%)
        };
    }
    
    /** Intervalo atual entre spawns: diminui com o tempo, até o mínimo. */
    private currentSpawnInterval(): number {
        const minutes = this.gameTime / 60000;
        return Math.max(this.minSpawnInterval, this.baseSpawnInterval / (1 + minutes * this.spawnRampPerMinute));
    }

    private getRandomEnemyType(): keyof typeof ENEMIES {
        const keys = (Object.keys(ENEMY_UNLOCK_MS) as (keyof typeof ENEMIES)[])
            .filter((type) => this.gameTime >= ENEMY_UNLOCK_MS[type]);
        const randomIndex = Math.floor(Math.random() * keys.length);
        return keys[randomIndex];
    }

    private spawnEnemy(): void {
        const scene = this.mesh.getScene();

        const enemyType = this.getRandomEnemyType();
        const stats = ENEMIES[enemyType];
        const mult = this.getEnemyMultiplier(); 
        const scaledSize = stats.size;
        const radius = scaledSize / 2;

        // Nasce ao redor do jogador (não do dono do script) e só em ponto livre da arena.
        const player = scene.getMeshByName("Player");
        const center = player?.position ?? this.mesh.position;
        const spot = Arena.randomSpawn(center.x, center.z, this.minSpawnRadius, this.maxSpawnRadius, radius);
        if (!spot || this.overlapsEnemy(spot, radius, true)) return;

        this.createEnemy(enemyType, {
            ...stats,
            hp: Math.round(stats.hp * mult.hp),
            maxHp: Math.round(stats.maxHp * mult.hp),
            xpDrop: Math.round(stats.xpDrop * mult.xp),
        }, spot);
    }

    private spawnBoss(level: number): void {
        const scene = this.mesh.getScene();
        const encounters = getBossEncounters(scene);
        const player = scene.getMeshByName("Player");
        if (!player) {
            encounters.retrySpawn();
            return;
        }
        const stats = getBossStats(level);
        player.computeWorldMatrix(true);
        const minDistance = BOSS.minSpawnDistance + stats.size / 2
            + player.getBoundingInfo().boundingSphere.radiusWorld;
        const spot = Arena.randomEdgeSpawn(player.position.x, player.position.z, minDistance, stats.size / 2);
        if (!spot || this.overlapsEnemy(spot, stats.size / 2)) {
            encounters.retrySpawn();
            return;
        }

        // A skin não depende do tempo de desbloqueio dos mobs comuns.
        const kinds = Object.keys(ENEMIES) as (keyof typeof ENEMIES)[];
        const kind = kinds[Math.floor(Math.random() * kinds.length)];
        const boss: BossHealth = { level, kind, hp: stats.hp, maxHp: stats.maxHp };
        try {
            const mesh = this.createEnemy(kind, stats, spot, boss);
            if (!encounters.activate(boss)) {
                mesh.dispose();
                return;
            }
            this.bossMesh = mesh;
            mesh.onDisposeObservable.addOnce(() => {
                encounters.finish(boss);
                if (this.bossMesh === mesh) this.bossMesh = null;
            });
        } catch (error) {
            encounters.retrySpawn();
            console.warn("Não foi possível criar o boss; uma nova tentativa será feita.", error);
        }
    }

    /** Evita começar dentro de um colisor, de onde moveWithCollisions não pode sair com segurança. */
    private overlapsEnemy(spot: { x: number; z: number }, radius: number, bossOnly = false): boolean {
        return EnemySpawner.enemies.some((enemy) => {
            if (enemy.isDisposed() || (bossOnly && !enemy.metadata?.boss)) return false;
            const reach = radius + (enemy.metadata?.initialStats?.size ?? 40) / 2 + 20;
            return Math.abs(spot.x - enemy.position.x) < reach
                && Math.abs(spot.z - enemy.position.z) < reach;
        });
    }

    private createEnemy(
        enemyType: keyof typeof ENEMIES,
        stats: EnemyStats,
        spot: { x: number; z: number },
        boss?: BossHealth,
    ): Mesh {
        const scene = this.mesh.getScene();
        const radius = stats.size / 2;
        const enemyMesh = MeshBuilder.CreateBox(boss ? "Boss" : "Enemy", { size: stats.size }, scene);
        EnemySpawner.enemies.push(enemyMesh);
        enemyMesh.onDisposeObservable.addOnce(() => {
            const index = EnemySpawner.enemies.indexOf(enemyMesh);
            if (index !== -1) EnemySpawner.enemies.splice(index, 1);
        });
        // Apoia o inimigo no chão da arena (o centro da caixa fica a "radius" acima do piso).
        enemyMesh.position.set(spot.x, ARENA.floorY + radius, spot.z);
        // O movimento colide pelos pés: uma esfera alta permitiria ao boss
        // deslizar para cima dos mobs pequenos e atravessá-los por cima.
        const footHeight = Math.min(radius, 20);
        enemyMesh.ellipsoid = new Vector3(radius, footHeight, radius);
        enemyMesh.ellipsoidOffset = new Vector3(0, footHeight - radius, 0);
        enemyMesh.checkCollisions = true;
        enemyMesh.collisionGroup = boss ? ENEMY_COLLISION_GROUPS.boss : ENEMY_COLLISION_GROUPS.mob;
        // Só o boss bloqueia mobs comuns. Paredes e colisores existentes continuam ativos.
        enemyMesh.collisionMask = ~ENEMY_COLLISION_GROUPS.mob;
        if (boss) enemyMesh.collisionMask = -1;
        enemyMesh.metadata = enemyMesh.metadata ?? {};
        enemyMesh.metadata.initialStats = { ...stats };
        enemyMesh.metadata.boss = boss;

        // Modelo visual (mesmo esquema do robô): o cubo fica invisível e continua cuidando das colisões.
        let model: EnemyModel | null = null;
        try {
            model = new EnemyModel(enemyMesh, enemyType);
        } catch (error) {
            console.warn(`Não foi possível criar o modelo do inimigo "${enemyType}"`, error);
        }
        enemyMesh.metadata.enemyModel = model;

        // Sem modelo, volta ao cubo com textura.
        if (!model) {
            enemyMesh.material = getEnemyMaterial(scene, enemyType);
        }

        try {
            applyScriptOnObject(enemyMesh, EnemyIA);
        } catch (error) {
            enemyMesh.dispose();
            throw error;
        }
        return enemyMesh;
    }

}
