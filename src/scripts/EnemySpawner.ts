import { Mesh, MeshBuilder } from "@babylonjs/core/Meshes";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { IScript, applyScriptOnObject } from "babylonjs-editor-tools";
import EnemyIA from "./EnemyIA";
import { ENEMIES } from "../entities/enemy";
import { GameState } from "../gameState";
import { getEnemyMaterial } from "../entities/textures";
import { EnemyModel } from "../entities/enemyModel";
import { Arena, ARENA } from "../entities/arena";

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


    public constructor(public mesh: Mesh) {}

    // A lista é estática: limpa ao iniciar e ao parar para não sobrar inimigo de uma cena antiga.
    public onStart(): void {
        EnemySpawner.enemies.length = 0;
    }

    public onStop(): void {
        EnemySpawner.enemies.length = 0;
    }

    public async onUpdate(): Promise<void> {
        if (GameState.isPaused || GameState.isGameOver) return;

        const dt = this.mesh.getScene().getEngine().getDeltaTime();

        this.timeSinceLastSpawn += dt;
        this.gameTime += dt;

        if (this.timeSinceLastSpawn >= this.currentSpawnInterval()) {
            this.timeSinceLastSpawn = 0;
            if (EnemySpawner.enemies.length < this.maxAliveEnemies) {
                await this.spawnEnemy();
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

    private async spawnEnemy(): Promise<void> {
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
        if (!spot) return; // sem lugar livre agora; tenta no próximo ciclo

        const enemyMesh = MeshBuilder.CreateBox("Enemy", { size: scaledSize }, scene);
        EnemySpawner.enemies.push(enemyMesh);
        // Apoia o inimigo no chão da arena (o centro da caixa fica a "radius" acima do piso).
        enemyMesh.position.set(spot.x, ARENA.floorY + radius, spot.z);
        enemyMesh.ellipsoid = new Vector3(radius, radius, radius);
        enemyMesh.metadata = enemyMesh.metadata ?? {};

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

        enemyMesh.metadata.initialStats = {
            ...stats,
            hp: Math.round(stats.hp * mult.hp),
            maxHp: Math.round(stats.maxHp * mult.hp),
            xpDrop: Math.round(stats.xpDrop * mult.xp),
            speed: stats.speed,
        };

        await applyScriptOnObject(enemyMesh, EnemyIA);
    }

}