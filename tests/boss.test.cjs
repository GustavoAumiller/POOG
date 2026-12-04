require("./register-typescript.cjs");
const { test, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");

// O export CommonJS do Editor depende do pacote legado "babylonjs". Este
// adaptador substitui apenas o registro dos scripts no ambiente sem navegador.
const load = Module._load;
Module._load = function (name, ...args) {
    if (name === "babylonjs-editor-tools") return {
        applyScriptOnObject(mesh, Script) {
            const instance = new Script(mesh);
            const scene = mesh.getScene();
            const start = scene.onBeforeRenderObservable.addOnce(() => instance.onStart?.());
            const update = scene.onBeforeRenderObservable.add(() => instance.onUpdate?.());
            mesh.onDisposeObservable.addOnce(() => {
                start.remove();
                update.remove();
                instance.onStop?.();
            });
            return instance;
        },
    };
    return load.call(this, name, ...args);
};

const { NullEngine, Scene, MeshBuilder, Vector3 } = require("@babylonjs/core");
const { BOSS, BossEncounters, getBossStats, getBossEncounters } = require("../src/entities/boss.ts");
const { Arena, ARENA, OBSTACLES } = require("../src/entities/arena.ts");
const { GameState } = require("../src/gameState.ts");
const { getBossRewardChoices } = require("../src/entities/upgrade.ts");
const { PLAYER } = require("../src/entities/player.ts");
const { ENEMIES } = require("../src/entities/enemy.ts");
const EnemyIA = require("../src/scripts/EnemyIA.ts").default;
const EnemySpawner = require("../src/scripts/EnemySpawner.ts").default;
const Player = require("../src/scripts/moving.ts").default;
const { Projectile } = require("../src/scripts/projectile.ts");
Module._load = load;

const engines = [];
function makeWorld() {
    const engine = new NullEngine();
    engine.getDeltaTime = () => 1000;
    engines.push(engine);
    const scene = new Scene(engine);
    const playerMesh = MeshBuilder.CreateBox("Player", { size: 100 }, scene);
    playerMesh.position.y = 0;
    const player = new Player(playerMesh);
    playerMesh.metadata = { playerComponent: player };
    // A apresentação é observada por um HUD falso; a progressão é a do jogo.
    const screens = [];
    player.unlockPointer = () => {};
    player.lockPointer = () => {};
    player.hud = {
        setHud() {}, setBoss() {}, closeOverlay() {}, dispose() {},
        showUpgrades(level, choices, pick) { screens.push({ type: "level", level, choices, pick }); },
        showBossReward(reward, choices, pick) { screens.push({ type: "boss", reward, choices, pick }); },
    };
    const spawner = new EnemySpawner(MeshBuilder.CreateGround("spawner", {}, scene));
    spawner.onStart();
    // Isola os encontros; mobs comuns usam GUI de canvas no navegador.
    spawner.spawnEnemy = () => {};
    GameState.isPaused = false;
    GameState.isGameOver = false;
    return { scene, playerMesh, player, spawner, screens, encounters: getBossEncounters(scene) };
}

afterEach(() => {
    for (const engine of engines.splice(0)) engine.dispose();
    EnemySpawner.enemies.length = 0;
    GameState.isPaused = false;
    GameState.isGameOver = false;
});

test("marcos repetidos e saltos de nível preservam a fila sem duplicar", () => {
    const encounters = new BossEncounters();
    encounters.reachLevel(9);
    assert.equal(encounters.advance(10000), null);
    encounters.reachLevel(30);
    encounters.reachLevel(30);
    for (const level of [10, 20, 30]) {
        assert.equal(encounters.warningLevel, level);
        assert.equal(encounters.advance(2999), null);
        assert.equal(encounters.advance(1), level);
        const boss = { level, kind: "slime", hp: 1000, maxHp: 1000 };
        assert.equal(encounters.activate(boss), true);
        assert.equal(encounters.advance(10000), null);
        assert.equal(encounters.activate(boss), false);
        encounters.finish({ ...boss });
        assert.equal(encounters.active, boss);
        encounters.finish(boss);
    }
    assert.equal(encounters.warningLevel, null);
});

test("atributos crescem por marco e o tamanho tem limite", () => {
    assert.deepEqual([10, 20, 30].map((level) => {
        const stats = getBossStats(level);
        return [stats.hp, stats.maxHp, stats.size];
    }), [[1000, 1000, 280], [2000, 2000, 300], [3000, 3000, 320]]);
    assert.equal(getBossStats(100).size, 400);
    assert.equal(getBossStats(100).xpDrop, 0);
});

test("reset limpa boss, fila e marcos; cenas possuem estados distintos", () => {
    const a = makeWorld();
    const b = makeWorld();
    a.encounters.reachLevel(30);
    assert.equal(b.encounters.warningLevel, null);
    a.encounters.reset();
    assert.equal(a.encounters.warningLevel, null);
    a.encounters.reachLevel(10);
    assert.equal(a.encounters.advance(3000), 10);
    a.scene.dispose();
    assert.equal(a.encounters.warningLevel, null);
    assert.equal(a.encounters.active, null);
});

test("spawn usa todas as bordas, respeitando corpo, obstáculos e distância", (t) => {
    // Fornece a geometria da arena sem criar suas texturas de canvas.
    t.mock.method(Arena, "isFree", (x, z, radius) =>
        Math.abs(x) <= ARENA.half - radius && Math.abs(z) <= ARENA.half - radius
        && !OBSTACLES.some((b) => Math.abs(x - b.x) < b.w / 2 + radius
            && Math.abs(z - b.z) < b.d / 2 + radius));
    let seed = 42;
    t.mock.method(Math, "random", () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32));
    const edges = new Set();
    for (let i = 0; i < 100; i++) {
        const spot = Arena.randomEdgeSpawn(1200, 1400, 1000, 200);
        assert.ok(spot);
        assert.ok(Arena.isFree(spot.x, spot.z, 220));
        assert.ok(Math.hypot(spot.x - 1200, spot.z - 1400) >= 1000);
        assert.ok(Math.max(Math.abs(spot.x), Math.abs(spot.z)) >= 1640);
        edges.add(Math.abs(spot.x) > Math.abs(spot.z) ? (spot.x < 0 ? "west" : "east") : (spot.z < 0 ? "south" : "north"));
    }
    assert.equal(edges.size, 4);
    assert.equal(Arena.randomEdgeSpawn(0, 0, 0, ARENA.half), null);
});

test("pausa congela aviso; boss não depende do limite de mobs nem do tempo de partida", () => {
    const { spawner, encounters, scene } = makeWorld();
    encounters.reachLevel(10);
    spawner.maxAliveEnemies = 0;
    spawner.gameTime = 600000;
    GameState.isPaused = true;
    for (let i = 0; i < 10; i++) spawner.onUpdate();
    assert.equal(encounters.active, null);
    GameState.isPaused = false;
    spawner.onUpdate();
    spawner.onUpdate();
    assert.equal(encounters.active, null);
    spawner.onUpdate();
    const mesh = scene.getMeshByName("Boss");
    assert.ok(mesh);
    assert.equal(mesh.metadata.initialStats.hp, 1000);
    assert.equal(mesh.metadata.initialStats.size, 280);
    assert.equal(mesh.metadata.initialStats.dmg, 2);
    assert.equal(encounters.active.hp, 1000);
    assert.equal(EnemySpawner.enemies.length, 1);
    for (let i = 0; i < 6; i++) spawner.onUpdate();
    assert.equal(EnemySpawner.enemies.length, 1);
});

test("falha de posição mantém o encontro para tentar novamente", (t) => {
    const world = makeWorld();
    world.encounters.reachLevel(10);
    const spawn = t.mock.method(Arena, "randomEdgeSpawn", () => null);
    for (let i = 0; i < 3; i++) world.spawner.onUpdate();
    assert.equal(world.encounters.warningLevel, 10);
    assert.equal(world.encounters.active, null);
    spawn.mock.restore();
    world.spawner.onUpdate();
    assert.equal(world.encounters.active.level, 10);
});

test("todas as skins podem aparecer antes de desbloquear os mobs comuns", (t) => {
    const world = makeWorld();
    world.encounters.reachLevel(30);
    const kinds = ["slime", "orc", "goblin"];
    for (let index = 0; index < kinds.length; index++) {
        const random = t.mock.method(Math, "random", () => (index + 0.5) / kinds.length);
        for (let i = 0; i < 3; i++) world.spawner.onUpdate();
        const boss = world.scene.getMeshByName("Boss");
        assert.equal(boss.metadata.boss.kind, kinds[index]);
        assert.ok(boss.metadata.enemyModel);
        boss.dispose();
        random.mock.restore();
    }
    assert.equal(world.encounters.active, null);
    assert.equal(EnemySpawner.enemies.length, 0);
});

test("dano atualiza vida fixa; morte entrega uma recompensa e libera a fila", () => {
    const world = makeWorld();
    world.encounters.reachLevel(20);
    for (let i = 0; i < 3; i++) world.spawner.onUpdate();
    world.scene.onBeforeRenderObservable.notifyObservers(world.scene);
    const boss = world.scene.getMeshByName("Boss");
    const ai = boss.metadata.enemyIAComponent;
    ai.takedmg(100, true);
    assert.equal(world.encounters.active.hp, 900);
    GameState.isPaused = true;
    ai.takedmg(2000, true);
    assert.equal(world.encounters.active.hp, 900);
    GameState.isPaused = false;
    ai.takedmg(2000, true);
    ai.takedmg(2000, true);
    assert.equal(boss.isDisposed(), true);
    assert.equal(world.encounters.active, null);
    assert.equal(world.encounters.warningLevel, 20);
    assert.equal(EnemySpawner.enemies.length, 0);
    assert.equal(world.screens.length, 1);
    assert.equal(world.screens[0].type, "boss");
});

test("recompensa cura até o máximo, concede XP uma vez e mantém menus em sequência", () => {
    const { player, screens } = makeWorld();
    player.statsP.hp = 9;
    player.statsP.xp = 7;
    player.receiveBossReward(10);
    player.receiveBossReward(10);
    assert.equal(player.statsP.hp, 10);
    assert.equal(player.statsP.xp, 57);
    assert.equal(screens.length, 1);
    assert.equal(screens[0].reward.healed, 1);
    assert.equal(GameState.isPaused, true);
    screens[0].pick(screens[0].choices[0]);
    assert.equal(screens[1].type, "level");
    assert.equal(player.statsP.level, 2);
    assert.equal(player.statsP.xp, 7);
    assert.equal(GameState.isPaused, true);
    screens[1].pick(screens[1].choices[0]);
    assert.equal(GameState.isPaused, false);
});

test("XP e recompensa recebidos durante uma escolha aguardam sem sobrepor menus", () => {
    const { player, screens } = makeWorld();
    player.addXp(50);
    player.addXp(65);
    player.receiveBossReward(10);
    assert.equal(screens.length, 1);
    screens[0].pick(screens[0].choices[0]);
    assert.equal(screens[1].type, "boss");
    screens[1].pick(screens[1].choices[0]);
    assert.equal(screens[2].type, "level");
    screens[2].pick(screens[2].choices[0]);
    assert.equal(GameState.isPaused, false);
});

test("subidas múltiplas registram o encontro e preservam o upgrade do nível 10", () => {
    const { player, screens, encounters } = makeWorld();
    player.statsP.level = 9;
    player.statsP.xpToNextLevel = 50;
    player.addXp(115);
    assert.equal(screens[0].level, 10);
    assert.ok(screens[0].choices.some((choice) => choice.id.startsWith("special_")));
    screens[0].pick(screens[0].choices[0]);
    assert.equal(screens[1].level, 11);
    screens[1].pick(screens[1].choices[0]);
    assert.equal(encounters.warningLevel, 10);
    assert.equal(encounters.advance(3000), 10);
});

test("recompensa oferece três opções válidas e distintas com qualquer arsenal", () => {
    for (const weapons of [["default"], ["default", "shotgun"], ["default", "shotgun", "fast_gun", "plasma_cannon"]]) {
        const stats = { ...PLAYER.player1, weapons };
        const choices = getBossRewardChoices(stats);
        assert.equal(choices.length, BOSS.rewardChoices);
        assert.equal(new Set(choices.map((u) => u.id)).size, choices.length);
        for (const choice of choices) {
            if (choice.requiresWeapon) assert.ok(weapons.includes(choice.requiresWeapon));
            if (choice.unlocksWeapon) assert.ok(!weapons.includes(choice.unlocksWeapon));
        }
        assert.ok(choices.every((u) => u.id.startsWith("special_") || u.unlocksWeapon));
    }
});

test("projétil grande alcança boss além do antigo limite de 250 unidades", () => {
    const world = makeWorld();
    const boss = MeshBuilder.CreateBox("Boss", { size: 400 }, world.scene);
    boss.position.set(400, 0, 0);
    let damage = 0;
    boss.metadata = { initialStats: { size: 400 }, enemyIAComponent: { takedmg(amount) { damage += amount; } } };
    const mesh = MeshBuilder.CreateSphere("test-projectile", { diameter: 500 }, world.scene);
    const projectile = new Projectile(mesh, Vector3.Zero(), 75, 250, "test");
    const result = Projectile.updateAll([projectile], [boss]);
    assert.equal(damage, 75);
    assert.equal(result.length, 0);
});

test("contato com o canto de um boss grande causa dano sem corte por distância", () => {
    const world = makeWorld();
    const boss = MeshBuilder.CreateBox("Boss", { size: 400 }, world.scene);
    boss.position.set(220, 0, 220);
    boss.computeWorldMatrix(true);
    world.playerMesh.computeWorldMatrix(true);
    boss.metadata = { initialStats: { size: 400, dmg: 2 } };
    EnemySpawner.enemies.push(boss);
    assert.equal(world.playerMesh.intersectsMesh(boss, false), true);
    world.player.checkEnemyCollisions();
    assert.equal(world.player.statsP.hp, 8);
});

test("parar remove o boss sem recompensa e limpa os encontros", () => {
    const world = makeWorld();
    world.encounters.reachLevel(20);
    for (let i = 0; i < 3; i++) world.spawner.onUpdate();
    world.spawner.onStop();
    assert.equal(world.scene.getMeshByName("Boss"), null);
    assert.equal(world.encounters.active, null);
    assert.equal(world.encounters.warningLevel, null);
    assert.equal(world.screens.length, 0);
});

function spawnBoss(world, x = 500, z = 0) {
    world.encounters.reachLevel(10);
    for (let i = 0; i < 3; i++) world.spawner.onUpdate();
    world.scene.onBeforeRenderObservable.notifyObservers(world.scene);
    const boss = world.scene.getMeshByName("Boss");
    boss.position.x = x;
    boss.position.z = z;
    boss.computeWorldMatrix(true);
    return boss;
}

function spawnMob(world, x, z = 0) {
    return world.spawner.createEnemy("slime", { ...ENEMIES.slime }, { x, z });
}

test("mobs são bloqueados pelo corpo invisível do boss, inclusive em passos grandes", () => {
    const world = makeWorld();
    world.scene.collisionsEnabled = true;
    const boss = spawnBoss(world);
    const mob = spawnMob(world, 1000);
    mob.computeWorldMatrix(true);
    for (let i = 0; i < 10; i++) {
        mob.moveWithCollisions(new Vector3(-600, 0, 0));
        mob.computeWorldMatrix(true);
    }
    assert.equal(boss.isVisible, false);
    assert.ok(mob.position.x >= boss.position.x + 140 + 30 - 0.1);
    assert.equal(mob.position.y, ARENA.floorY + 30);
});

test("boss em movimento também é bloqueado pelos mobs menores", () => {
    const world = makeWorld();
    world.scene.collisionsEnabled = true;
    const boss = spawnBoss(world);
    const mob = spawnMob(world, 1000);
    mob.computeWorldMatrix(true);
    const floorHeight = boss.position.y;
    for (let i = 0; i < 10; i++) {
        boss.moveWithCollisions(new Vector3(600, 0, 0));
        boss.computeWorldMatrix(true);
    }
    assert.ok(boss.position.x <= mob.position.x - 140 - 30 + 0.1);
    assert.equal(boss.position.y, floorHeight);
});

test("mobs comuns continuam livres entre si", () => {
    const world = makeWorld();
    world.scene.collisionsEnabled = true;
    const mob = spawnMob(world, 1000);
    const other = spawnMob(world, 500);
    mob.computeWorldMatrix(true);
    other.computeWorldMatrix(true);
    mob.moveWithCollisions(new Vector3(-600, 0, 0));
    assert.ok(mob.position.x < other.position.x);
});

test("boss não nasce sobre mobs; mobs não nascem dentro do boss", (t) => {
    const world = makeWorld();
    const mob = spawnMob(world, 500);
    world.encounters.reachLevel(10);
    t.mock.method(Arena, "randomEdgeSpawn", () => ({ x: 500, z: 0 }));
    for (let i = 0; i < 3; i++) world.spawner.onUpdate();
    assert.equal(world.encounters.active, null);
    mob.dispose();
    world.spawner.onUpdate();
    assert.ok(world.encounters.active);
    t.mock.method(Arena, "randomSpawn", () => ({ x: 500, z: 0 }));
    // Usa o spawner real de mobs, que o fixture desativa durante os outros testes.
    EnemySpawner.prototype.spawnEnemy.call(world.spawner);
    assert.equal(EnemySpawner.enemies.length, 1);
    assert.equal(EnemySpawner.enemies[0].name, "Boss");
});

test("XP é reduzido na morte e volta ao valor original para mobs já vivos após matar o boss", () => {
    const world = makeWorld();
    const drops = [];
    world.player.addXp = (amount) => drops.push(amount);
    function prepareMob(x) {
        const mesh = spawnMob(world, x);
        const ai = new EnemyIA(mesh);
        // Carrega o estado de combate sem criar a GUI de canvas dos mobs no Node.
        ai.stats = { ...mesh.metadata.initialStats };
        return { mesh, ai };
    }
    world.encounters.reachLevel(10);
    const before = prepareMob(1200);
    before.ai.takedmg(100, true);
    assert.deepEqual(drops, [25]); // Durante o aviso ainda não existe boss.
    const existing = prepareMob(1200);
    // Não dispara a GUI dos mobs: só o boss precisa iniciar para receber dano.
    for (let i = 0; i < 3; i++) world.spawner.onUpdate();
    const boss = world.scene.getMeshByName("Boss");
    const bossAI = new EnemyIA(boss);
    bossAI.onStart();
    existing.ai.takedmg(100, true);
    const during = prepareMob(1300);
    const survivor = prepareMob(1400);
    during.ai.takedmg(100, true);
    assert.deepEqual(drops, [25, 6, 6]);
    assert.equal(survivor.mesh.metadata.initialStats.xpDrop, 25);
    bossAI.takedmg(2000, true);
    assert.equal(world.encounters.active, null);
    // Fecha a pausa de recompensa para matar o mob que nasceu durante a luta.
    GameState.isPaused = false;
    survivor.ai.takedmg(100, true);
    assert.deepEqual(drops, [25, 6, 6, 25]);
    assert.equal(world.screens[0].type, "boss");
});
