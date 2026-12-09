import Phaser from 'phaser';
import { TerrainGenerator } from '../terrainGenerator';
import { EventBus } from '../EventBus';
import {
  TILE_SIZE,
  CHUNK_SIZE,
  CHUNK_PIXELS,
  WORLD_SIZE,
  WORLD_PIXELS,
  DEFAULT_TERRAIN_CONFIG,
  getRandomSeed,
} from '../../types/game';
import type { TerrainConfig } from '../../types/game';
import { BIOMES } from '../config/biomes';
import { FLOOR_GID_BASE, FLOORS_TILESET_GID_BASE } from '../config/tileset-map';
import { shouldFade, smoothAlpha } from '../systems/occlusionSystem';
import type { AlphaMask, TreeOccluder } from '../systems/occlusionSystem';
import { CombatSystem, type AbilityDefinition, type AbilityHudState, type CombatStyleHudState } from '../systems/combatSystem';
import { PlayerProgression, type AttributeId, type Attributes } from '../systems/playerProgression';
import { QuestManager, STARTER_QUEST, type QuestSnapshot } from '../systems/questManager';
import { NpcActor } from '../entities/NpcActor';
import { EnemyActor, type EnemyDefinition } from '../entities/EnemyActor';
import {
  computeRelativeMoveVector,
  computeScreenDepth,
  getIdleFrameForDirection,
  worldDeltaToScreen,
  worldVectorToScreenDirection,
  type PlayerDirection,
} from '../systems/movementControls';
import {
  createShadowLayer,
  DEFAULT_LIGHT_ANGLE,
  ProjectedShadow,
} from '../systems/shadowSystem';
import {
  CHARACTER_ORIGIN_Y,
  configureCharacterSprite,
} from '../systems/characterSpriteRegistration';

interface TreeObstacle {
  x: number;
  y: number;
  r: number;
}

interface ActiveTree extends TreeOccluder {
  image: Phaser.GameObjects.Image;
  alpha: number;
}

interface ActiveBush {
  image: Phaser.GameObjects.Image;
  wasInRange: boolean;
  rotationOffset: { degrees: number };
}

interface ActiveRock {
  image: Phaser.GameObjects.Image;
  x: number;
  y: number;
  alpha: number;
}

interface BillboardSprite {
  image: Phaser.GameObjects.Image;
  x: number;
  y: number;
  depthOffset: number;
  sway?: TreeSway;
  rotationOffset?: { degrees: number };
}

interface TreeSway {
  phase: number;
  cyclesPerSecond: number;
}

interface ActiveChunk {
  cx: number;
  cy: number;
  tilemap: Phaser.Tilemaps.Tilemap;
  groundLayer: Phaser.Tilemaps.TilemapLayer;
  transitionLayer: Phaser.Tilemaps.TilemapLayer;
  waterLayer: Phaser.Tilemaps.TilemapLayer;
  props: Phaser.GameObjects.Image[];
  billboards: BillboardSprite[];
  shadows: ProjectedShadow[];
  bushes: ActiveBush[];
  trees: ActiveTree[];
  rocks: ActiveRock[];
  obstacles: TreeObstacle[];
}

export interface HudNpcTarget {
  id: string;
  name: string;
  icon: string;
}

export interface GameHudState {
  level: number;
  xp: number;
  nextXp: number;
  health: number;
  maxHealth: number;
  stamina: number;
  maxStamina: number;
  quest: QuestSnapshot;
  styles: CombatStyleHudState[];
  selectedStyleId: string | null;
  skills: AbilityHudState[];
  selectedSkill: number | null;
  skillPoints: number;
  stats: Attributes;
  nearNpc: HudNpcTarget | null;
}

const banditVariant = (genderRow: 0 | 1, direction: PlayerDirection): EnemyDefinition => ({
  textureKey: 'bandits',
  targetName: 'Bandido',
  maxHealth: 50,
  moveSpeed: 34,
  aggroRange: 170,
  attackRange: 34,
  attackDamage: 8,
  attackCooldownMs: 1100,
  respawnDelayMs: 4500,
  xpReward: 25,
  scale: 0.5,
  frame: genderRow * 8 + getIdleFrameForDirection(direction),
});

const BANDIT_VARIANTS: readonly EnemyDefinition[] = [
  banditVariant(0, 'south'),
  banditVariant(0, 'east'),
  banditVariant(0, 'north'),
  banditVariant(1, 'south'),
  banditVariant(1, 'east'),
];

export type { PlayerDirection };

export class TerrainScene extends Phaser.Scene {
  private generator!: TerrainGenerator;
  private config: TerrainConfig = { ...DEFAULT_TERRAIN_CONFIG, seed: getRandomSeed() };

  // Chunks ativos na memória
  private loadedChunks = new Map<string, ActiveChunk>();
  private loadQueue: { cx: number; cy: number }[] = [];

  // Personagem Jogável
  private player!: Phaser.GameObjects.Sprite;
  private shadowLayer!: Phaser.GameObjects.Layer;
  private playerShadow!: ProjectedShadow;
  private playerFacing: PlayerDirection = 'south';
  private playerFrameOffset = 0;
  private playerRadius = 8;

  // Controles
  private cursors!: Phaser.Types.Input.Keyboard.CursorKeys;
  private keyW!: Phaser.Input.Keyboard.Key;
  private keyA!: Phaser.Input.Keyboard.Key;
  private keyS!: Phaser.Input.Keyboard.Key;
  private keyD!: Phaser.Input.Keyboard.Key;
  private keyShift!: Phaser.Input.Keyboard.Key;

  private lastPlayerCx = -99999;
  private lastPlayerCy = -99999;
  private treeMaskCache = new Map<string, AlphaMask>();
  private keyF2!: Phaser.Input.Keyboard.Key;
  private biomeHud!: Phaser.GameObjects.Text;
  private biomeHudVisible = false;
  private lastBiomeTileX = -1;
  private lastBiomeTileY = -1;
  private currentBiomeName = '';

  // Minimapa Mundial
  private minimapContainer!: Phaser.GameObjects.Container;
  private minimapImage!: Phaser.GameObjects.Image;
  private minimapPlayerDot!: Phaser.GameObjects.Arc;
  private minimapPlayerRing!: Phaser.GameObjects.Arc;
  private minimapSpawnDot!: Phaser.GameObjects.Arc;
  private minimapCoordsText!: Phaser.GameObjects.Text;
  private minimapVisible = false;
  private keyM!: Phaser.Input.Keyboard.Key;
  private readonly MINIMAP_DISP_SIZE = 280;

  // Spawn point (em tiles)
  private spawnTileX = 0;
  private spawnTileY = 0;
  private readonly progression = new PlayerProgression();
  private readonly combat = new CombatSystem();
  private readonly quests = new QuestManager([STARTER_QUEST]);
  private npcs: NpcActor[] = [];
  private enemies: EnemyActor[] = [];
  private combatClock = 0;
  private lastStateEmit = 0;
  private nearNpc: NpcActor | null = null;
  private dialogueOpen = false;
  private dashRemaining = 0;
  private dashDirectionX = 0;
  private dashDirectionY = 0;
  private dashCooldown = 0;
  private facingX = 0;
  private facingY = -1;
  private isRightDragging = false;
  private lastRightDragX = 0;
  private cameraRotation = 0;
  private lightAngle = DEFAULT_LIGHT_ANGLE;
  private lastSyncedCameraRotation = Number.NaN;

  constructor() {
    super('TerrainScene');
  }

  init(): void {
    this.config.seed = getRandomSeed();
    this.progression.reset();
    this.combat.reset();
    this.quests.reset();
    this.dialogueOpen = false;
    this.nearNpc = null;
    this.dashRemaining = 0;
    this.dashCooldown = 0;
    this.facingX = 0;
    this.facingY = -1;
    this.playerFacing = 'north';
    this.isRightDragging = false;
    this.lastRightDragX = 0;
    this.cameraRotation = 0;
    this.lightAngle = DEFAULT_LIGHT_ANGLE;
    this.lastSyncedCameraRotation = Number.NaN;
  }

  create(): void {
    this.generator = new TerrainGenerator(this.config);
    this.playerFrameOffset = 0;
    this.createCombatAnimations();

    // Encontra ponto de spawn e registra patch de terra no generator
    const spawnTile = this.findScenicSpawnPoint(
      Math.floor(WORLD_SIZE / 2),
      Math.floor(WORLD_SIZE / 2)
    );
    this.spawnTileX = spawnTile.x;
    this.spawnTileY = spawnTile.y;
    this.generator.setSpawnPoint(this.spawnTileX, this.spawnTileY);

    const spawnPxX = spawnTile.x * TILE_SIZE + 8;
    const spawnPxY = spawnTile.y * TILE_SIZE + 8;

    this.shadowLayer = createShadowLayer(this);

    // Usa a direção e o gênero selecionados na tela inicial.
    this.playerShadow = new ProjectedShadow(this, {
      x: spawnPxX,
      y: spawnPxY,
      texture: 'player',
      frame: this.getIdleFrame(this.playerFacing),
      originX: 0.5,
      originY: CHARACTER_ORIGIN_Y,
      baseScale: 0.5,
      heightFactor: 0.55,
      contactWidth: 12,
      contactHeight: 5,
      trunkWidth: 9,
      staticShift: 2,
      bridgeLength: 7,
      shadowLayer: this.shadowLayer,
    }).applyProjection(this.lightAngle, this.cameraRotation);

    this.player = this.add.sprite(spawnPxX, spawnPxY, 'player', this.getIdleFrame(this.playerFacing));
    configureCharacterSprite(this.player, 0.5);
    this.player.setDepth(computeScreenDepth(spawnPxX, spawnPxY, this.cameraRotation));

    // Câmera principal segue o personagem
    const cam = this.cameras.main;
    cam.setBounds(0, 0, WORLD_PIXELS, WORLD_PIXELS);
    cam.setZoom(2);
    cam.roundPixels = true;
    cam.centerOn(spawnPxX, spawnPxY);
    cam.startFollow(this.player, true, 1, 1);

    this.scale.on('resize', (gameSize: Phaser.Structs.Size) => {
      this.cameras.main.setSize(gameSize.width, gameSize.height);
      this.updateVisibleChunks(true);
      this.repositionMinimap();
    });

    this.updateVisibleChunks(true);
    this.setupInputs();
    this.setupMinimap();
    this.createActors(spawnPxX, spawnPxY);
    this.setupGameplayEvents();
    this.emitGameState(true);
    this.biomeHud = this.add.text(12, 12, '', { fontFamily: 'monospace', fontSize: '12px', color: '#ffffff', backgroundColor: '#17221dcc', padding: { x: 6, y: 4 } });
    this.biomeHud.setScrollFactor(0).setDepth(1000000).setVisible(false);
    this.exposeDebugApi();

    EventBus.emit('terrain-ready', {
      seed: this.config.seed,
      width: WORLD_SIZE,
      height: WORLD_SIZE,
    });
  }

  private exposeDebugApi(): void {
    if (!import.meta.env.DEV) return;
    const debugApi = {
      teleportToBiome: (name: string): boolean => {
        const query = name.toLocaleLowerCase('pt-BR');
        for (let y = 64; y < WORLD_SIZE; y += 64) {
          for (let x = 64; x < WORLD_SIZE; x += 64) {
            const sample = this.generator.sampleWorld(x, y);
            const label = BIOMES[sample.biome].name.toLocaleLowerCase('pt-BR');
            if (sample.biome === query || label.includes(query)) {
              this.teleportToTile(x, y);
              return true;
            }
          }
        }
        return false;
      },
      teleport: (x: number, y: number): void => this.teleportToTile(x, y),
      setZoom: (zoom: number): void => {
        this.cameras.main.setZoom(Phaser.Math.Clamp(Math.round(zoom), 1, 4));
        this.updateVisibleChunks(true);
      },
      biomeAt: (x: number, y: number): string => this.generator.getBiomeName(Math.floor(x), Math.floor(y)),
      regenerate: (seed?: number): void => this.regenerate(seed),
      stats: (): { fps: number; chunks: number; displayObjects: number; trees: number; props: number } => {
        let trees = 0;
        let props = 0;
        for (const chunk of this.loadedChunks.values()) {
          trees += chunk.trees.length;
          props += chunk.props.length;
        }
        return {
          fps: this.game.loop.actualFps,
          chunks: this.loadedChunks.size,
          displayObjects: this.children.length,
          trees,
          props,
        };
      },
    };
    (window as Window & { __GAME_DEBUG__?: typeof debugApi }).__GAME_DEBUG__ = debugApi;
  }

  private teleportToTile(tileX: number, tileY: number): void {
    const x = Phaser.Math.Clamp(tileX, 0, WORLD_SIZE - 1) * TILE_SIZE + 8;
    const y = Phaser.Math.Clamp(tileY, 0, WORLD_SIZE - 1) * TILE_SIZE + 8;
    this.player.setPosition(x, y);
    this.playerShadow.setPosition(x, y);
    this.cameras.main.centerOn(x, y);
    this.updateVisibleChunks(true);
  }


  private createCombatAnimations(): void {
    const animations = [
      { key: 'combat-swing', texture: 'fx-swing', frames: 7, rate: 18 },
      { key: 'combat-impact', texture: 'fx-impact', frames: 8, rate: 18 },
      { key: 'combat-shockwave', texture: 'fx-shockwave', frames: 8, rate: 15 },
      { key: 'combat-ground-slam', texture: 'fx-ground-slam', frames: 9, rate: 14 },
    ] as const;

    for (const animation of animations) {
      if (this.anims.exists(animation.key)) continue;
      this.anims.create({
        key: animation.key,
        frames: this.anims.generateFrameNumbers(animation.texture, { start: 0, end: animation.frames - 1 }),
        frameRate: animation.rate,
        repeat: 0,
      });
    }
  }

  private getIdleFrame(dir: PlayerDirection): number {
    return this.playerFrameOffset + getIdleFrameForDirection(dir);
  }

  private isSpawnSafe(tx: number, ty: number): boolean {
    return this.generator.isWalkable(tx, ty);
  }

  private findScenicSpawnPoint(startX: number, startY: number): { x: number; y: number } {
    for (let r = 5; r < 400; r += 4) {
      for (const [dx, dy] of [
        [r, 0], [-r, 0], [0, r], [0, -r],
        [Math.floor(r * 0.7), Math.floor(r * 0.7)],
        [-Math.floor(r * 0.7), Math.floor(r * 0.7)],
        [Math.floor(r * 0.7), -Math.floor(r * 0.7)],
        [-Math.floor(r * 0.7), -Math.floor(r * 0.7)],
      ]) {
        const tx = startX + dx;
        const ty = startY + dy;
        if (this.isSpawnSafe(tx, ty)) {
          let hasNearbyLake = false;
          for (let step = 12; step <= 24; step += 4) {
            if (
              !this.generator.isLand(tx + step, ty) ||
              !this.generator.isLand(tx - step, ty) ||
              !this.generator.isLand(tx, ty + step) ||
              !this.generator.isLand(tx, ty - step)
            ) {
              hasNearbyLake = true;
              break;
            }
          }
          if (hasNearbyLake) {
            return { x: tx, y: ty };
          }
        }
      }
    }

    return this.findLandSpawnPoint(startX, startY);
  }

  private findLandSpawnPoint(startX: number, startY: number): { x: number; y: number } {
    if (this.isSpawnSafe(startX, startY)) {
      return { x: startX, y: startY };
    }

    for (let r = 1; r < 500; r += 5) {
      for (let dx = -r; dx <= r; dx += 5) {
        if (this.isSpawnSafe(startX + dx, startY + r)) return { x: startX + dx, y: startY + r };
        if (this.isSpawnSafe(startX + dx, startY - r)) return { x: startX + dx, y: startY - r };
      }
      for (let dy = -r; dy <= r; dy += 5) {
        if (this.isSpawnSafe(startX + r, startY + dy)) return { x: startX + r, y: startY + dy };
        if (this.isSpawnSafe(startX - r, startY + dy)) return { x: startX - r, y: startY + dy };
      }
    }

    return { x: startX, y: startY };
  }

  private getRotatedCullPadding(): { padX: number; padY: number } {
    const cam = this.cameras.main;
    const zoom = Math.max(0.5, cam.zoom || 2);
    const halfW = cam.width / (2 * zoom);
    const halfH = cam.height / (2 * zoom);
    const halfDiag = Math.hypot(halfW, halfH);
    return {
      padX: Math.ceil((halfDiag - halfW) / TILE_SIZE) + 12,
      padY: Math.ceil((halfDiag - halfH) / TILE_SIZE) + 12,
    };
  }

  private syncChunkCullPadding(): void {
    const { padX, padY } = this.getRotatedCullPadding();
    for (const chunk of this.loadedChunks.values()) {
      chunk.groundLayer.setCullPadding(padX, padY);
      chunk.transitionLayer.setCullPadding(padX, padY);
      chunk.waterLayer.setCullPadding(padX, padY);
    }
  }

  private updateVisibleChunks(force = false): void {
    if (force) {
      this.syncChunkCullPadding();
    }
    const playerX = this.player?.x ?? (this.spawnTileX * TILE_SIZE + 8);
    const playerY = this.player?.y ?? (this.spawnTileY * TILE_SIZE + 8);

    const playerCx = Math.floor(playerX / CHUNK_PIXELS);
    const playerCy = Math.floor(playerY / CHUNK_PIXELS);

    if (!force && playerCx === this.lastPlayerCx && playerCy === this.lastPlayerCy) {
      return; // Jogador ainda no mesmo chunk; custo de CPU = 0!
    }

    this.lastPlayerCx = playerCx;
    this.lastPlayerCy = playerCy;

    const maxChunksX = Math.ceil(WORLD_SIZE / CHUNK_SIZE);
    const maxChunksY = Math.ceil(WORLD_SIZE / CHUNK_SIZE);

    // Raio dinâmico baseado na diagonal da tela para evitar cortes ao girar ou dar zoom out
    const cam = this.cameras.main;
    const zoom = Math.max(0.5, cam.zoom || 2);
    const halfDiagPx = Math.hypot(cam.width, cam.height) / (2 * zoom);
    const LOAD_RADIUS = Math.max(3, Math.ceil((halfDiagPx + CHUNK_PIXELS) / CHUNK_PIXELS));
    const minCx = Math.max(0, playerCx - LOAD_RADIUS);
    const maxCx = Math.min(maxChunksX - 1, playerCx + LOAD_RADIUS);
    const minCy = Math.max(0, playerCy - LOAD_RADIUS);
    const maxCy = Math.min(maxChunksY - 1, playerCy + LOAD_RADIUS);

    // Descarregamento estrito fora do raio de renderização
    const UNLOAD_RADIUS = LOAD_RADIUS;

    // Apaga qualquer chunk que estiver além do raio de histerese
    for (const [key, chunk] of this.loadedChunks.entries()) {
      const distCx = Math.abs(chunk.cx - playerCx);
      const distCy = Math.abs(chunk.cy - playerCy);
      if (distCx > UNLOAD_RADIUS || distCy > UNLOAD_RADIUS) {
        this.unloadChunk(key, chunk);
      }
    }

    // Identifica chunks necessários na grade 5x5
    for (let cy = minCy; cy <= maxCy; cy++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const key = `${cx},${cy}`;
        if (this.loadedChunks.has(key)) continue;

        if (force) {
          this.loadChunk(cx, cy);
        } else {
          if (!this.loadQueue.some((item) => item.cx === cx && item.cy === cy)) {
            this.loadQueue.push({ cx, cy });
          }
        }
      }
    }

    // Ordena fila pelos chunks mais próximos do jogador
    if (this.loadQueue.length > 1) {
      this.loadQueue.sort((a, b) => {
        const distA = Math.hypot((a.cx + 0.5) * CHUNK_PIXELS - playerX, (a.cy + 0.5) * CHUNK_PIXELS - playerY);
        const distB = Math.hypot((b.cx + 0.5) * CHUNK_PIXELS - playerX, (b.cy + 0.5) * CHUNK_PIXELS - playerY);
        return distA - distB;
      });
    }
  }

  private getTreeParams(type: string): { colRadius: number; colOffsetY: number } {
    if (type === 'tree-frost-pine') return { colRadius: 10, colOffsetY: -6 };
    if (type === 'tree-sapling') return { colRadius: 4, colOffsetY: -2 };
    if (type === 'tree-dry') return { colRadius: 10, colOffsetY: -5 };
    if (type === 'tree-pine') return { colRadius: 10, colOffsetY: -6 };
    if (type === 'tree-brown-pine' || type === 'tree-red-pine') {
      return { colRadius: 14, colOffsetY: -8 };
    }
    return { colRadius: 12, colOffsetY: -6 };
  }

  /** Máscara alfa do sprite completo: a translucidez inclui copa, galhos e tronco. */
  private getTreeMask(type: string): AlphaMask {
    const cached = this.treeMaskCache.get(type);
    if (cached) return cached;

    const source = this.textures.get(type).getSourceImage() as HTMLImageElement;
    const canvas = document.createElement('canvas');
    canvas.width = source.width;
    canvas.height = source.height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error(`Não foi possível criar a máscara alfa de ${type}`);
    context.drawImage(source, 0, 0);
    const mask: AlphaMask = {
      width: source.width,
      height: source.height,
      data: context.getImageData(0, 0, source.width, source.height).data,
    };
    this.treeMaskCache.set(type, mask);
    return mask;
  }

  private loadChunk(cx: number, cy: number): void {
    const chunkData = this.generator.generateChunk(cx, cy);
    const chunkWorldX = cx * CHUNK_PIXELS;
    const chunkWorldY = cy * CHUNK_PIXELS;

    const map = this.make.tilemap({ tileWidth: TILE_SIZE, tileHeight: TILE_SIZE, width: CHUNK_SIZE, height: CHUNK_SIZE });
    const waterTileset = map.addTilesetImage('water-tiles', 'water-tiles', TILE_SIZE, TILE_SIZE, 0, 0, 1)!;
    const biomeTileset = map.addTilesetImage('biome-floors', 'biome-floors', TILE_SIZE, TILE_SIZE, 0, 0, FLOOR_GID_BASE)!;
    const floorTileset = map.addTilesetImage('floor-tiles', 'floor-tiles', TILE_SIZE, TILE_SIZE, 0, 0, FLOORS_TILESET_GID_BASE)!;

    const { padX, padY } = this.getRotatedCullPadding();
    const groundLayer = map.createBlankLayer('ground', [biomeTileset, floorTileset], chunkWorldX, chunkWorldY)!;
    const transitionLayer = map.createBlankLayer('transition', [biomeTileset, floorTileset], chunkWorldX, chunkWorldY)!;
    const waterLayer = map.createBlankLayer('water', waterTileset, chunkWorldX, chunkWorldY)!;
    groundLayer.setDepth(-100003).setCullPadding(padX, padY);
    transitionLayer.setDepth(-100002).setCullPadding(padX, padY);
    waterLayer.setDepth(-100001).setCullPadding(padX, padY);

    for (let ly = 0; ly < CHUNK_SIZE; ly++) {
      for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        const groundTile = chunkData.groundTiles[ly][lx];
        if (groundTile !== -1) groundLayer.putTileAt(groundTile, lx, ly);
        const dirtTile = chunkData.dirtTiles[ly][lx];
        if (dirtTile !== -1) transitionLayer.putTileAt(dirtTile, lx, ly);
        const waterTile = chunkData.waterTiles[ly][lx];
        if (waterTile !== -1) waterLayer.putTileAt(waterTile, lx, ly);
      }
    }

    const props: Phaser.GameObjects.Image[] = [];
    const billboards: BillboardSprite[] = [];
    const shadows: ProjectedShadow[] = [];
    const bushes: ActiveBush[] = [];
    const trees: ActiveTree[] = [];
    const rocks: ActiveRock[] = [];
    const obstacles: TreeObstacle[] = [];
    const registerBillboard = (
      image: Phaser.GameObjects.Image,
      x: number,
      y: number,
      depthOffset: number,
      sway?: TreeSway,
      rotationOffset?: { degrees: number },
    ): void => {
      image.setRotation(-this.cameraRotation + Phaser.Math.DegToRad(rotationOffset?.degrees ?? 0));
      image.setDepth(computeScreenDepth(x, y, this.cameraRotation) + depthOffset);
      props.push(image);
      billboards.push({ image, x, y, depthOffset, sway, rotationOffset });
    };
    const registerProjectedShadow = (
      textureKey: string,
      x: number,
      y: number,
      originX: number,
      originY: number,
      baseScale: number,
      heightFactor: number,
      contactWidth: number,
      trunkWidth?: number,
      staticShift?: number,
      bridgeLength?: number,
    ): void => {
      const shadow = new ProjectedShadow(this, {
        x,
        y,
        texture: textureKey,
        originX,
        originY,
        baseScale,
        heightFactor,
        contactWidth,
        trunkWidth,
        staticShift,
        bridgeLength,
        shadowLayer: this.shadowLayer,
      }).applyProjection(this.lightAngle, this.cameraRotation);
      shadows.push(shadow);
    };

    for (const prop of chunkData.props) {
      if (prop.type.startsWith('tree')) {
        const params = this.getTreeParams(prop.type);
        const mask = this.getTreeMask(prop.type);
        const topY = prop.y - mask.height;
        const contactW = Math.max(12, mask.width * 0.32);

        registerProjectedShadow(prop.type, prop.x, prop.y, 0.5, 1, 1, 0.56, contactW, contactW * 0.80, 6, 13);

        // Um único sprite evita emendas no recorte e permite desbotar a árvore inteira.
        const image = this.add.image(prop.x, prop.y, prop.type);
        image.setOrigin(0.5, 1);
        registerBillboard(image, prop.x, prop.y, 0.01, this.createTreeSway());

        trees.push({
          image, x: prop.x, baseY: prop.y,
          spriteTop: topY, spriteBottom: prop.y,
          spriteWidth: mask.width, mask, wasFaded: false, alpha: 1,
        });
        obstacles.push({ x: prop.x, y: prop.y + params.colOffsetY, r: params.colRadius });
      } else if (prop.type === 'bush' || prop.type === 'bush-dry') {
        const bushKey = prop.type === 'bush-dry' ? 'bush-dry' : 'bush';
        const bushScale = prop.scale ?? 1;
        registerProjectedShadow(bushKey, prop.x, prop.y, 0.5, 0.85, bushScale, 0.56, 22 * bushScale, 18 * bushScale, 2 * bushScale, 7 * bushScale);

        const bush = this.add.image(prop.x, prop.y, bushKey);
        bush.setOrigin(0.5, 0.85);
        if (prop.scale) bush.setScale(prop.scale);
        if (prop.tint) bush.setTint(prop.tint);
        const rotationOffset = { degrees: 0 };
        registerBillboard(bush, prop.x, prop.y, 0, undefined, rotationOffset);
        bushes.push({ image: bush, wasInRange: false, rotationOffset });
      } else if (prop.type === 'rock' || prop.type === 'rock-gray') {
        const rockScale = prop.scale ?? 1;
        registerProjectedShadow(prop.type, prop.x, prop.y, 0.5, 0.92, rockScale, 0.54, 22 * rockScale, 18 * rockScale, 2 * rockScale, 7 * rockScale);

        const rock = this.add.image(prop.x, prop.y, prop.type);
        rock.setOrigin(0.5, 0.92);
        if (prop.scale) rock.setScale(prop.scale);
        registerBillboard(rock, prop.x, prop.y, 0);
        rocks.push({ image: rock, x: prop.x, y: prop.y, alpha: 1.0 });
        obstacles.push({ x: prop.x, y: prop.y - 4, r: 9 });
      } else if (prop.type === 'rock-small') {
        const rockScale = prop.scale ?? 1;
        registerProjectedShadow(prop.type, prop.x, prop.y, 0.5, 0.8, rockScale, 0.50, 12 * rockScale, 10 * rockScale, 1.5 * rockScale, 5 * rockScale);

        const rock = this.add.image(prop.x, prop.y, prop.type);
        rock.setOrigin(0.5, 0.8);
        if (prop.scale) rock.setScale(prop.scale);
        registerBillboard(rock, prop.x, prop.y, 0);
      }
    }

    this.loadedChunks.set(`${cx},${cy}`, {
      cx, cy, tilemap: map, groundLayer, transitionLayer, waterLayer, props, billboards, shadows, bushes, trees, rocks, obstacles,
    });
  }


  private unloadChunk(key: string, chunk: ActiveChunk): void {
    this.loadQueue = this.loadQueue.filter((item) => !(item.cx === chunk.cx && item.cy === chunk.cy));
    for (const bush of chunk.bushes) {
      this.tweens.killTweensOf(bush.image);
      this.tweens.killTweensOf(bush.rotationOffset);
    }
    for (const prop of chunk.props) {
      this.tweens.killTweensOf(prop);
      prop.destroy();
    }
    for (const shadow of chunk.shadows) {
      shadow.destroy();
    }
    chunk.groundLayer.destroy();
    chunk.transitionLayer.destroy();
    chunk.waterLayer.destroy();
    chunk.tilemap.destroy();
    this.loadedChunks.delete(key);
  }

  public regenerate(newSeed?: number): void {
    this.loadQueue = [];
    this.config.seed = newSeed ?? (Math.floor(Math.random() * 900000) + 100000);
    this.generator.reseed(this.config.seed);
    this.lastBiomeTileX = -1;
    this.lastBiomeTileY = -1;

    for (const [key, chunk] of this.loadedChunks.entries()) {
      this.unloadChunk(key, chunk);
    }
    this.loadedChunks.clear();
    this.treeMaskCache.clear();

    const spawnTile = this.findScenicSpawnPoint(
      Math.floor(WORLD_SIZE / 2),
      Math.floor(WORLD_SIZE / 2)
    );
    this.spawnTileX = spawnTile.x;
    this.spawnTileY = spawnTile.y;
    this.generator.setSpawnPoint(this.spawnTileX, this.spawnTileY);

    const spawnPxX = spawnTile.x * TILE_SIZE + 8;
    const spawnPxY = spawnTile.y * TILE_SIZE + 8;

    this.player.setPosition(spawnPxX, spawnPxY);
    this.player.setDepth(spawnPxY);
    this.playerShadow.setPosition(spawnPxX, spawnPxY);

    this.cameraRotation = 0;
    this.lastSyncedCameraRotation = Number.NaN;
    this.isRightDragging = false;
    this.facingX = 0;
    this.facingY = -1;
    this.playerFacing = 'north';
    this.cameras.main.setRotation(0);
    this.cameras.main.setFollowOffset(0, 0);
    this.cameras.main.centerOn(spawnPxX, spawnPxY);

    this.lastPlayerCx = -99999;
    this.lastPlayerCy = -99999;
    this.closeDialogue();
    this.updateVisibleChunks(true);
    this.createActors(spawnPxX, spawnPxY);
    this.generateMinimapTexture();
    this.updateMinimapSpawn();
    this.emitGameState(true);
    EventBus.emit('terrain-regenerated', this.config.seed);
  }

  private setupInputs(): void {
    if (this.input.keyboard) {
      this.cursors = this.input.keyboard.createCursorKeys();
      this.keyW = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.W);
      this.keyA = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.A);
      this.keyS = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.S);
      this.keyD = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.D);
      this.keyShift = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.SHIFT);

      this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.R).on('down', () => {
        if (!this.dialogueOpen) this.regenerate();
      });
      this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE).on('down', () => {
        if (!this.dialogueOpen) this.regenerate();
      });
      this.keyM = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.M);
      this.keyM.on('down', () => this.toggleMinimap());
      this.keyF2 = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.F2);
      this.keyF2.on('down', () => { this.biomeHudVisible = !this.biomeHudVisible; this.biomeHud.setVisible(this.biomeHudVisible); });
    }

    // Zoom com a roda do mouse mantido para visualização agradável
    this.input.on('wheel', (_p: Phaser.Input.Pointer, _o: unknown[], _dx: number, dy: number) => {
      const cam = this.cameras.main;
      const targetZoom = Phaser.Math.Clamp(Math.round(cam.zoom) + (dy > 0 ? -1 : 1), 1, 4);
      cam.setZoom(targetZoom);
      this.updateVisibleChunks(true);
    });

    this.input.mouse?.disableContextMenu();

    const stopRightDrag = (): void => {
      this.isRightDragging = false;
    };

    const handleWindowPointerUp = (event: PointerEvent): void => {
      if (event.button === 2 || (event.buttons & 2) === 0) {
        stopRightDrag();
      }
    };

    window.addEventListener('pointerup', handleWindowPointerUp);
    window.addEventListener('blur', stopRightDrag);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      window.removeEventListener('pointerup', handleWindowPointerUp);
      window.removeEventListener('blur', stopRightDrag);
    });

    this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      if (this.dialogueOpen) return;
      if (pointer.button === 2 || (pointer.rightButtonDown() && !this.isRightDragging)) {
        this.isRightDragging = true;
        this.lastRightDragX = pointer.x;
        this.alignFacingToCameraNorth();
      }
      if (pointer.button === 0 && this.combat.activeStyleId !== null) {
        this.basicAttack();
      }
    });

    this.input.on('pointerup', (pointer: Phaser.Input.Pointer) => {
      if (!pointer.rightButtonDown()) {
        stopRightDrag();
      }
    });

    this.input.on('pointermove', (pointer: Phaser.Input.Pointer) => {
      if (this.dialogueOpen || !pointer.rightButtonDown()) {
        stopRightDrag();
        return;
      }
      if (!this.isRightDragging) return;

      const rawDx = pointer.x - this.lastRightDragX;
      this.lastRightDragX = pointer.x;
      const dx = Phaser.Math.Clamp(rawDx, -64, 64);
      this.cameraRotation -= dx * 0.0065;
      this.alignFacingToCameraNorth();
    });

    EventBus.off('regenerate-world');
    EventBus.on('regenerate-world', (seed?: number) => {
      this.regenerate(seed);
    });
  }

  private setupGameplayEvents(): void {
    const events = [
      'accept-quest',
      'close-dialogue',
      'talk-to-npc',
      'talk-to-village-leader',
      'toggle-style',
      'select-skill',
      'spend-stat',
      'use-skill',
      'use-skill-key',
      'request-dash',
    ];
    events.forEach((eventName) => EventBus.off(eventName));

    EventBus.on('accept-quest', (questId?: string) => {
      // Closing dialogue always releases gameplay input, even if the quest is
      // already active or the UI emitted a stale accept event.
      this.resumePlayerInput();
      const accepted = this.quests.accept(questId);
      if (accepted) {
        EventBus.emit('notice', `Missão aceita: derrote ${accepted.goal} ${accepted.targetName.toLowerCase()}!`);
      }
      EventBus.emit('dialogue', null);
      this.emitGameState(true);
    });

    EventBus.on('close-dialogue', () => {
      this.closeDialogue();
    });

    EventBus.on('talk-to-npc', () => this.talkToNearbyNpc());
    EventBus.on('talk-to-village-leader', () => this.talkToNearbyNpc());

    EventBus.on('toggle-style', (styleId: string) => {
      if (this.dialogueOpen) return;
      this.combat.toggleStyle(styleId);
      this.emitGameState(true);
    });

    EventBus.on('select-skill', (index: number) => {
      if (this.dialogueOpen) return;
      if (Number.isInteger(index) && this.combat.selectAbility(index, this.progression)) {
        this.emitGameState(true);
      }
    });

    EventBus.on('use-skill', (index: number) => {
      this.attack(index);
    });

    EventBus.on('use-skill-key', (key: string) => {
      if (typeof key !== 'string') return;
      const index = this.combat.findAbilityIndexByKey(key);
      if (index >= 0) {
        this.attack(index);
      }
    });

    EventBus.on('request-dash', () => this.startDash());

    EventBus.on('spend-stat', (stat: AttributeId) => {
      if (this.progression.spendAttribute(stat)) {
        this.emitGameState(true);
      }
    });
  }

  private closeDialogue(): void {
    this.resumePlayerInput();
    EventBus.emit('dialogue', null);
    this.emitGameState(true);
  }

  private resumePlayerInput(): void {
    this.dialogueOpen = false;
    this.dashRemaining = 0;
    this.input.keyboard?.resetKeys();

    // The dialogue buttons can take focus from Phaser's canvas. Restore it so
    // WASD works immediately after accepting or closing a mission.
    const canvas = this.game.canvas;
    if (canvas) {
      canvas.tabIndex = 0;
      canvas.focus({ preventScroll: true });
    }
  }

  private talkToNearbyNpc(): void {
    if (!this.nearNpc || this.dialogueOpen) return;
    this.dialogueOpen = true;
    const payload = this.quests.getDialogue(this.nearNpc.name, this.nearNpc.icon, this.nearNpc.questId);
    EventBus.emit('dialogue', payload);
    this.emitGameState(true);
  }

  private startDash(): void {
    if (this.dialogueOpen) return;
    if (this.time.now < this.dashCooldown) return;
    if (!this.progression.spendStamina(this.progression.dashStaminaCost)) return;

    const forwardInput = Number(this.keyW?.isDown || this.cursors?.up?.isDown) - Number(this.keyS?.isDown || this.cursors?.down?.isDown);
    const strafeInput = Number(this.keyD?.isDown || this.cursors?.right?.isDown) - Number(this.keyA?.isDown || this.cursors?.left?.isDown);
    const camForwardX = -Math.sin(this.cameraRotation);
    const camForwardY = -Math.cos(this.cameraRotation);
    const { moveX, moveY } = computeRelativeMoveVector(camForwardX, camForwardY, forwardInput, strafeInput);
    this.dashDirectionX = moveX !== 0 || moveY !== 0 ? moveX : this.facingX;
    this.dashDirectionY = moveX !== 0 || moveY !== 0 ? moveY : this.facingY;
    this.dashRemaining = 0.15;
    this.dashCooldown = this.time.now + this.progression.dashCooldownMs;
    this.playCombatEffect('fx-shockwave', 'combat-shockwave', this.player.x, this.player.y - 10, 0.46, -this.cameraRotation);
    this.emitGameState(true);
  }

  private findNearbyWalkable(x: number, y: number): { x: number; y: number } {
    for (let r = 0; r <= 12; r++) {
      for (let dx = -r; dx <= r; dx++) {
        for (const dy of [-r, r]) {
          const px = x + dx * TILE_SIZE;
          const py = y + dy * TILE_SIZE;
          if (this.generator.isWalkable(Math.floor(px / TILE_SIZE), Math.floor(py / TILE_SIZE))) {
            return { x: px, y: py };
          }
        }
      }
    }
    return { x, y };
  }

  private destroyActors(): void {
    this.npcs.forEach((npc) => npc.destroy());
    this.enemies.forEach((enemy) => enemy.destroy());
    this.npcs = [];
    this.enemies = [];
    this.nearNpc = null;
  }

  private createActors(playerX: number, playerY: number): void {
    this.destroyActors();

    const leaderSpot = this.findNearbyWalkable(playerX + 7 * TILE_SIZE, playerY);
    const leader = new NpcActor(this, {
      id: 'village-leader',
      name: 'LÍDER DO VILAREJO',
      labelName: 'LÍDER',
      x: leaderSpot.x,
      y: leaderSpot.y,
      icon: '/assets/character/generated/pixel-native/village-leader-portrait.png',
      questId: STARTER_QUEST.id,
      textureKey: 'village-leader',
      frame: 0,
      scale: 0.54,
      shadowLayer: this.shadowLayer,
    });
    this.npcs.push(leader);

    BANDIT_VARIANTS.forEach((definition, index) => {
      const angle = (Math.PI * 2 * index) / BANDIT_VARIANTS.length;
      const spot = this.findNearbyWalkable(
        leaderSpot.x + Math.cos(angle) * 185,
        leaderSpot.y + Math.sin(angle) * 145,
      );
      const enemy = new EnemyActor(this, `bandit-${index}`, spot.x, spot.y, definition, this.shadowLayer);
      this.enemies.push(enemy);
    });
  }

  private emitGameState(force = false): void {
    if (!force && this.time.now - this.lastStateEmit < 120) return;
    this.lastStateEmit = this.time.now;
    const snapshot = this.progression.snapshot();
    const state: GameHudState = {
      level: snapshot.level,
      xp: snapshot.xp,
      nextXp: snapshot.nextXp,
      health: snapshot.health,
      maxHealth: snapshot.maxHealth,
      stamina: snapshot.stamina,
      maxStamina: snapshot.maxStamina,
      quest: this.quests.current,
      styles: this.combat.getStyleHudStates(),
      selectedStyleId: this.combat.activeStyleId,
      skills: this.combat.getAbilityStates(this.progression, this.time.now),
      selectedSkill: this.combat.selectedAbilityIndex,
      skillPoints: snapshot.skillPoints,
      stats: snapshot.stats,
      nearNpc: this.nearNpc ? { id: this.nearNpc.id, name: this.nearNpc.name, icon: this.nearNpc.icon } : null,
    };
    EventBus.emit('game-state', state);
  }

  private awardExperience(amount: number): void {
    const gainedLevels = this.progression.addExperience(amount);
    gainedLevels.forEach((newLevel) => {
      EventBus.emit('notice', `Nível ${newLevel}! Vida e estamina restauradas.`);
    });
  }

  private spawnSwingEffect(ability: AbilityDefinition): void {
    const distance = Math.min(28, ability.range * 0.45);
    const hitX = this.player.x + this.facingX * distance;
    const hitY = this.player.y - 12 + this.facingY * distance;
    const rotation = Math.atan2(this.facingY, this.facingX) - this.cameraRotation;
    this.playCombatEffect('fx-swing', 'combat-swing', hitX, hitY, 0.64, rotation);
  }

  private spawnImpactEffect(ability: AbilityDefinition, x: number, y: number): void {
    const heavy = ability.id === 'hammer';
    this.playCombatEffect(
      heavy ? 'fx-ground-slam' : 'fx-impact',
      heavy ? 'combat-ground-slam' : 'combat-impact',
      x,
      y - 6,
      heavy ? 0.78 : 0.64,
      -this.cameraRotation,
    );
  }

  private playCombatEffect(texture: string, animation: string, x: number, y: number, scale: number, rotation: number): void {
    const effect = this.add.sprite(x, y, texture, 0)
      .setOrigin(0.5, 0.5)
      .setScale(scale)
      .setRotation(rotation)
      .setDepth(computeScreenDepth(x, y, this.cameraRotation) + 4);
    effect.play(animation);
    effect.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => effect.destroy());
  }

  private basicAttack(): void {
    if (this.dialogueOpen || this.combat.activeStyleId === null) return;
    const result = this.combat.tryBasicAttack(
      this.time.now,
      this.progression,
      { x: this.player.x, y: this.player.y },
      { x: this.facingX, y: this.facingY },
      this.enemies,
    );
    this.handleAttackResult(result);
  }

  private attack(skillIndex: number): void {
    if (this.dialogueOpen) return;
    const result = this.combat.tryAttack(
      skillIndex,
      this.time.now,
      this.progression,
      { x: this.player.x, y: this.player.y },
      { x: this.facingX, y: this.facingY },
      this.enemies,
    );
    this.handleAttackResult(result);
  }

  private handleAttackResult(result: ReturnType<CombatSystem['tryAttack']>): void {
    if (result.status === 'blocked') return;

    this.spawnSwingEffect(result.ability);
    if (result.status === 'hit') {
      const target = this.enemies.find((enemy) => enemy.id === result.targetId);
      if (target) this.spawnImpactEffect(result.ability, target.x, target.y);
      if (target && target.receiveDamage(result.damage)) {
        this.handleEnemyDefeat(target, result.ability);
      }
    }
    this.emitGameState(true);
  }

  private handleEnemyDefeat(enemy: EnemyActor, ability: AbilityDefinition): void {
    const anchor = this.npcs[0] ?? this.player;
    enemy.defeat(() => this.findNearbyWalkable(
      anchor.x + Phaser.Math.Between(-240, 240),
      anchor.y + Phaser.Math.Between(-190, 190),
    ));

    const totalMastery = this.progression.gainAbilityMastery(ability.id);
    this.awardExperience(enemy.xpReward);

    const questCompletion = this.quests.recordDefeat(enemy.targetName);
    if (questCompletion) {
      this.progression.rewardSkillPoints(questCompletion.reward.skillPoints);
      this.awardExperience(questCompletion.reward.experience);
      EventBus.emit('notice', `Missão concluída: +${questCompletion.reward.skillPoints} pontos de atributo.`);
    }

    const unlocked = this.combat.findUnlockedAbilityAtMastery(totalMastery);
    if (unlocked) {
      EventBus.emit('notice', `Nova técnica desbloqueada: ${unlocked.name}!`);
    }
  }

  private updateCombat(delta: number): void {
    const dt = delta / 1000;
    this.combatClock += delta;

    const closestNpc = this.npcs.find((npc) => npc.isPlayerInRange(this.player.x, this.player.y)) ?? null;
    if (closestNpc !== this.nearNpc) {
      this.nearNpc = closestNpc;
      this.emitGameState(true);
    }

    if (this.progression.stamina < this.progression.maxStamina) {
      this.progression.recoverStamina(dt * this.progression.staminaRegenPerSecond);
    }

    const canStepTo = (wx: number, wy: number): boolean => (
      this.generator.isWalkable(Math.floor(wx / TILE_SIZE), Math.floor(wy / TILE_SIZE))
    );

    for (const npc of this.npcs) {
      npc.updateOrientation(this.player.x, this.player.y, this.cameraRotation, this.lightAngle);
    }

    for (const enemy of this.enemies) {
      enemy.updateAI(dt, this.combatClock, this.player.x, this.player.y, this.cameraRotation, this.lightAngle, canStepTo, (damage) => {
        const defeated = this.progression.takeDamage(damage);
        this.player.setTint(0xff5454);
        this.time.delayedCall(130, () => {
          if (this.player.active) this.player.clearTint();
        });
        if (defeated) {
          this.player.setPosition(this.spawnTileX * TILE_SIZE + 8, this.spawnTileY * TILE_SIZE + 8);
          EventBus.emit('notice', 'Você foi derrotado e voltou ao ponto de partida.');
        }
        this.emitGameState(true);
      });
    }

    this.emitGameState();
  }

  /**
   * Verifica colisão do círculo do jogador com troncos de árvores e rochas ativas nos chunks vizinhos.
   */
  private checkObstacleCollision(targetX: number, targetY: number): boolean {
    const pRadius = this.playerRadius;
    const playerCx = Math.floor(targetX / CHUNK_PIXELS);
    const playerCy = Math.floor(targetY / CHUNK_PIXELS);

    for (let dcy = -1; dcy <= 1; dcy++) {
      for (let dcx = -1; dcx <= 1; dcx++) {
        const chunk = this.loadedChunks.get(`${playerCx + dcx},${playerCy + dcy}`);
        if (!chunk) continue;

        for (const obs of chunk.obstacles) {
          const dx = targetX - obs.x;
          const dy = targetY - obs.y;
          const minDist = pRadius + obs.r;
          if (dx * dx + dy * dy < minDist * minDist) {
            return true; // Colidiu com tronco ou rocha
          }
        }
      }
    }

    return false;
  }

  /**
   * Verifica se a posição do jogador está em terra firme (impede entrar na água profunda).
   * Verifica múltiplos pontos ao redor do pé do jogador (raio ~6px).
   */
  private isWalkable(targetX: number, targetY: number): boolean {
    const r = this.playerRadius - 1;
    const checks = [
      [targetX, targetY],
      [targetX - r, targetY],
      [targetX + r, targetY],
      [targetX, targetY - r * 0.5],
      [targetX, targetY + r * 0.5],
    ];
    let seenMask = 0;
    for (let i = 0; i < 5; i++) {
      const tileX = Math.floor(checks[i][0] / TILE_SIZE);
      const tileY = Math.floor(checks[i][1] / TILE_SIZE);
      const key = ((tileY & 0xff) << 8) | (tileX & 0xff);
      if ((seenMask & (1 << (key & 31))) && i > 0) {
        // Fast skip se é provável ser o mesmo tile
      }
      seenMask |= 1 << (key & 31);
      if (!this.generator.isWalkable(tileX, tileY)) return false;
    }
    return true;
  }

  private generateMinimapTexture(): void {
    const size = 200;
    let canvasTex: Phaser.Textures.CanvasTexture;
    if (this.textures.exists('world-minimap-tex')) {
      canvasTex = this.textures.get('world-minimap-tex') as Phaser.Textures.CanvasTexture;
    } else {
      canvasTex = this.textures.createCanvas('world-minimap-tex', size, size)!;
    }
    const ctx = canvasTex.getContext();
    const imgData = ctx.createImageData(size, size);
    const data = imgData.data;
    const step = WORLD_SIZE / size;
    const landGrid: boolean[][] = [];

    for (let py = 0; py < size; py++) {
      landGrid[py] = [];
      for (let px = 0; px < size; px++) {
        landGrid[py][px] = this.generator.isLand(Math.floor(px * step), Math.floor(py * step));
      }
    }

    for (let py = 0; py < size; py++) {
      for (let px = 0; px < size; px++) {
        const wx = Math.floor(px * step);
        const wy = Math.floor(py * step);
        const land = landGrid[py][px];
        let nearShore = false;
        for (let oy = -1; oy <= 1 && !nearShore; oy++) {
          for (let ox = -1; ox <= 1; ox++) {
            const nx = px + ox;
            const ny = py + oy;
            if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
            if (land ? !landGrid[ny][nx] : landGrid[ny][nx]) { nearShore = true; break; }
          }
        }
        const sample = this.generator.sampleWorld(wx, wy, land, nearShore);
        const color = BIOMES[sample.biome].minimap;
        const idx = (py * size + px) * 4;
        data[idx] = color[0];
        data[idx + 1] = color[1];
        data[idx + 2] = color[2];
        data[idx + 3] = 255;
      }
    }
    ctx.putImageData(imgData, 0, 0);
    canvasTex.refresh();
  }

  private setupMinimap(): void {
    this.generateMinimapTexture();

    const W = this.scale.width;
    const H = this.scale.height;
    const centerX = W / 2;
    const centerY = H / 2;
    const boxW = 340;
    const boxH = 410;

    this.minimapContainer = this.add.container(centerX, centerY);
    this.minimapContainer.setDepth(999999);
    this.minimapContainer.setScrollFactor(0);
    this.minimapContainer.setVisible(false);

    // Fundo escuro com estilo RPG
    const bg = this.add.rectangle(0, 0, boxW, boxH, 0x0c1322, 0.94);
    const border = this.add.rectangle(0, 0, boxW + 2, boxH + 2);
    border.setStrokeStyle(2, 0x5a9a6b, 1);

    // Cabeçalho
    const title = this.add.text(0, -180, '🗺️ MAPA MUNDIAL', {
      fontFamily: 'sans-serif',
      fontSize: '15px',
      color: '#ffd166',
      fontStyle: 'bold',
    }).setOrigin(0.5, 0.5);

    const subtitle = this.add.text(0, -162, 'Extensão Total: 5.000 × 5.000 Tiles', {
      fontFamily: 'sans-serif',
      fontSize: '11px',
      color: '#94a3b8',
    }).setOrigin(0.5, 0.5);

    // Imagem do minimapa
    this.minimapImage = this.add.image(0, -10, 'world-minimap-tex');
    this.minimapImage.setDisplaySize(this.MINIMAP_DISP_SIZE, this.MINIMAP_DISP_SIZE);

    // Moldura interna do mapa
    const mapFrame = this.add.rectangle(0, -10, this.MINIMAP_DISP_SIZE + 2, this.MINIMAP_DISP_SIZE + 2);
    mapFrame.setStrokeStyle(1, 0x223344, 1);

    // Marcador de Spawn
    const sx = (this.spawnTileX * TILE_SIZE) / WORLD_PIXELS;
    const sy = (this.spawnTileY * TILE_SIZE) / WORLD_PIXELS;
    const mapLeft = -this.MINIMAP_DISP_SIZE / 2;
    const mapTop = -10 - this.MINIMAP_DISP_SIZE / 2;

    this.minimapSpawnDot = this.add.circle(mapLeft + sx * this.MINIMAP_DISP_SIZE, mapTop + sy * this.MINIMAP_DISP_SIZE, 4, 0x00e5ff);
    this.minimapSpawnDot.setStrokeStyle(1, 0xffffff);

    // Marcador do Jogador (ponto dourado + anel pulsante)
    this.minimapPlayerRing = this.add.circle(0, 0, 7, 0xffea75, 0.35);
    this.minimapPlayerRing.setStrokeStyle(1.5, 0xffea75);

    this.minimapPlayerDot = this.add.circle(0, 0, 4, 0xffdd00);
    this.minimapPlayerDot.setStrokeStyle(1, 0x000000);

    // Texto de coordenadas e bioma
    this.minimapCoordsText = this.add.text(0, 145, 'Carregando coordenadas...', {
      fontFamily: 'sans-serif',
      fontSize: '11px',
      color: '#ffffff',
    }).setOrigin(0.5, 0.5);

    // Dicas de atalho
    const footerText = this.add.text(0, 172, '[M] Fechar Mapa   •   [R] Novo Mundo', {
      fontFamily: 'sans-serif',
      fontSize: '11px',
      color: '#ffd166',
    }).setOrigin(0.5, 0.5);

    this.minimapContainer.add([
      border, bg, title, subtitle,
      this.minimapImage, mapFrame,
      this.minimapSpawnDot,
      this.minimapPlayerRing, this.minimapPlayerDot,
      this.minimapCoordsText, footerText
    ]);
  }

  private repositionMinimap(): void {
    if (!this.minimapContainer) return;
    this.minimapContainer.setPosition(this.scale.width / 2, this.scale.height / 2);
  }

  private updateMinimapSpawn(): void {
    if (!this.minimapSpawnDot) return;
    const sx = (this.spawnTileX * TILE_SIZE) / WORLD_PIXELS;
    const sy = (this.spawnTileY * TILE_SIZE) / WORLD_PIXELS;
    const mapLeft = -this.MINIMAP_DISP_SIZE / 2;
    const mapTop = -10 - this.MINIMAP_DISP_SIZE / 2;
    this.minimapSpawnDot.setPosition(mapLeft + sx * this.MINIMAP_DISP_SIZE, mapTop + sy * this.MINIMAP_DISP_SIZE);
  }

  private toggleMinimap(): void {
    this.minimapVisible = !this.minimapVisible;
    this.minimapContainer.setVisible(this.minimapVisible);
  }

  private updateMinimap(time: number): void {
    const tx = Math.floor(this.player.x / TILE_SIZE);
    const ty = Math.floor(this.player.y / TILE_SIZE);
    if (this.biomeHudVisible || this.minimapVisible) {
      if (tx !== this.lastBiomeTileX || ty !== this.lastBiomeTileY) {
        this.lastBiomeTileX = tx;
        this.lastBiomeTileY = ty;
        this.currentBiomeName = this.generator.getBiomeName(tx, ty);
      }
      if (this.biomeHudVisible && this.biomeHud) this.biomeHud.setText(`${this.currentBiomeName}  (${tx}, ${ty})`);
    }
    if (!this.minimapVisible) return;

    const nx = Phaser.Math.Clamp(this.player.x / WORLD_PIXELS, 0, 1);
    const ny = Phaser.Math.Clamp(this.player.y / WORLD_PIXELS, 0, 1);
    const mapLeft = -this.MINIMAP_DISP_SIZE / 2;
    const mapTop = -10 - this.MINIMAP_DISP_SIZE / 2;

    const dotX = mapLeft + nx * this.MINIMAP_DISP_SIZE;
    const dotY = mapTop + ny * this.MINIMAP_DISP_SIZE;

    this.minimapPlayerDot.setPosition(dotX, dotY);
    this.minimapPlayerRing.setPosition(dotX, dotY);

    const pulse = 1.0 + Math.sin(time * 0.007) * 0.35;
    this.minimapPlayerRing.setScale(pulse);
    this.minimapPlayerRing.setAlpha(0.65 - Math.sin(time * 0.007) * 0.25);

    this.minimapCoordsText.setText(`Pos: ${tx}, ${ty}  •  ${this.currentBiomeName}`);
  }

  private spawnLeafParticles(x: number, y: number, dirX: number, dirY: number, count = 5): void {
    const leafColors = [0x3e7a32, 0x529e42, 0x6ab854, 0x2d5a24, 0x488a38];
    for (let i = 0; i < count; i++) {
      // Posição inicial no topo da folhagem do arbusto
      const px = x + (Math.random() - 0.5) * 14;
      const py = (y - 4) + (Math.random() - 0.5) * 6;
      const col = leafColors[Math.floor(Math.random() * leafColors.length)];

      // Partícula pixel art: pequenos quadrados nítidos de 1x1 ou 2x2 pixels
      const pSize = Math.random() < 0.4 ? 1 : 2;
      const pixel = this.add.rectangle(Math.round(px), Math.round(py), pSize, pSize, col);
      pixel.setRotation(-this.cameraRotation);
      pixel.setDepth(computeScreenDepth(x, y, this.cameraRotation) + 20);
      pixel.setAlpha(1.0);

      // Deslocamento horizontal e vertical sutis (arraste do vento/passo)
      const hDrift = (dirX !== 0 ? dirX * (4 + Math.random() * 6) : (Math.random() - 0.5) * 8);
      const vDrift = (dirY !== 0 ? dirY * (2 + Math.random() * 4) : 0);
      const targetX = Math.round(px + hDrift + (Math.random() - 0.5) * 4);

      // Nível do chão onde o pixel vai pousar
      const groundY = Math.round(y + 8 + vDrift + Math.random() * 5);
      const hopHeight = 3 + Math.random() * 5;

      // 1. Pequeno salto/descolamento inicial da folha para cima
      this.tweens.add({
        targets: pixel,
        x: Math.round(px + hDrift * 0.3),
        y: Math.round(py - hopHeight),
        duration: 90 + Math.random() * 40,
        ease: 'Quad.easeOut',
        onComplete: () => {
          // 2. Queda com aceleração de gravidade em direção ao chão
          const fallDuration = 280 + Math.random() * 120;
          this.tweens.add({
            targets: pixel,
            x: targetX,
            y: groundY,
            duration: fallDuration,
            ease: 'Quad.easeIn',
            onComplete: () => {
              // 3. Fica um instante parada no chão e então some suavemente
              this.tweens.add({
                targets: pixel,
                alpha: 0,
                duration: 350,
                delay: 250 + Math.random() * 200,
                ease: 'Linear',
                onComplete: () => {
                  pixel.destroy();
                }
              });
            }
          });
        }
      });
    }
  }

  private rustleBush(bush: ActiveBush, moveX: number, moveY: number, isEntry: boolean): void {
    this.tweens.killTweensOf(bush.rotationOffset);

    const screenMove = worldDeltaToScreen(moveX, moveY, this.cameraRotation);
    const direction = Math.abs(screenMove.x) > 0.25
      ? Math.sign(screenMove.x)
      : Math.sign(screenMove.y) || 1;
    const targetDegrees = isEntry ? 8 * direction : -5 * direction;

    this.tweens.add({
      targets: bush.rotationOffset,
      degrees: targetDegrees,
      duration: 90,
      ease: 'Quad.easeOut',
      onComplete: () => {
        this.tweens.add({
          targets: bush.rotationOffset,
          degrees: 0,
          duration: 280,
          ease: 'Elastic.easeOut',
          easeParams: [1.1, 0.45],
          onComplete: () => {
            bush.rotationOffset.degrees = 0;
          }
        });
      }
    });

    this.spawnLeafParticles(bush.image.x, bush.image.y - 6, moveX, moveY, isEntry ? 5 : 3);
  }

  private alignFacingToCameraNorth(): void {
    this.facingX = -Math.sin(this.cameraRotation);
    this.facingY = -Math.cos(this.cameraRotation);
    this.playerFacing = 'north';
  }

  private createTreeSway(): TreeSway {
    return {
      phase: Math.random() * Math.PI * 2,
      cyclesPerSecond: 0.1 + Math.random() * 0.08,
    };
  }

  private syncBillboardAndShadowTransforms(time: number): void {
    const rotationChanged = this.lastSyncedCameraRotation !== this.cameraRotation;
    this.lastSyncedCameraRotation = this.cameraRotation;
    const rot = -this.cameraRotation;

    for (const chunk of this.loadedChunks.values()) {
      for (const item of chunk.billboards) {
        const swayAngle = item.sway
          ? Math.sin((time / 1000 * item.sway.cyclesPerSecond + item.sway.phase / (Math.PI * 2)) * Math.PI * 2) * 0.025
          : 0;
        if (rotationChanged) {
          item.image.setDepth(computeScreenDepth(item.x, item.y, this.cameraRotation) + item.depthOffset);
        }
        const rustleAngle = Phaser.Math.DegToRad(item.rotationOffset?.degrees ?? 0);
        if (rotationChanged || item.sway || item.rotationOffset) {
          item.image.setRotation(rot + swayAngle + rustleAngle);
        }
      }
      if (rotationChanged) {
        for (const shadow of chunk.shadows) {
          shadow.applyProjection(this.lightAngle, this.cameraRotation);
        }
      }
    }
  }

  private updatePointerAimAndCamera(time: number): void {
    const cam = this.cameras.main;
    cam.setRotation(this.cameraRotation);
    this.syncBillboardAndShadowTransforms(time);

    if (this.dialogueOpen || !this.input.activePointer.rightButtonDown()) {
      this.isRightDragging = false;
    }

    if (this.isRightDragging) {
      this.alignFacingToCameraNorth();
      return;
    }

    this.playerFacing = worldVectorToScreenDirection(this.facingX, this.facingY, this.cameraRotation);
  }

  override update(time: number, delta: number): void {
    if (!this.player) return;

    const dt = delta / 1000;
    this.updatePointerAimAndCamera(time);

    const isDashing = this.dashRemaining > 0;
    const isRunning = Boolean(this.keyShift?.isDown && this.progression.stamina > 0 && !this.dialogueOpen && !isDashing);
    const baseSpeed = isDashing ? 540 : isRunning ? 185 : 115;

    // ── 1. LEITURA DOS COMANDOS DE DIREÇÃO RELATIVOS À CÂMERA ──────────────
    let moveX = 0;
    let moveY = 0;

    if (!this.dialogueOpen) {
      const forwardInput = Number(this.keyW?.isDown || this.cursors?.up?.isDown) - Number(this.keyS?.isDown || this.cursors?.down?.isDown);
      const strafeInput = Number(this.keyD?.isDown || this.cursors?.right?.isDown) - Number(this.keyA?.isDown || this.cursors?.left?.isDown);
      const camForwardX = -Math.sin(this.cameraRotation);
      const camForwardY = -Math.cos(this.cameraRotation);
      const relativeMove = computeRelativeMoveVector(camForwardX, camForwardY, forwardInput, strafeInput);
      moveX = relativeMove.moveX;
      moveY = relativeMove.moveY;
    }
    if (isDashing) {
      moveX = this.dashDirectionX;
      moveY = this.dashDirectionY;
    }

    const isMoving = moveX !== 0 || moveY !== 0;
    if (isMoving && !this.isRightDragging) {
      const moveLength = Math.hypot(moveX, moveY);
      this.facingX = moveX / moveLength;
      this.facingY = moveY / moveLength;
      this.playerFacing = worldVectorToScreenDirection(this.facingX, this.facingY, this.cameraRotation);
    }

    // ── 2. MOVIMENTAÇÃO COM COLISÃO SUAVE E DESLIZAMENTO (SLIDE COLLISION) ──
    if (isMoving) {
      const dx = moveX * baseSpeed * dt;
      const dy = moveY * baseSpeed * dt;
      if (isRunning) this.progression.spendStamina(dt * 20);

      // Pé do personagem (ponto de contato com chão)
      const footX = this.player.x;
      const footY = this.player.y;

      // Movimento no eixo X
      const tryX = footX + dx;
      if (this.isWalkable(tryX, footY) && !this.checkObstacleCollision(tryX, footY)) {
        this.player.x = tryX;
      }

      // Movimento no eixo Y
      const newFootX = this.player.x;
      const tryFootY = footY + dy;
      if (this.isWalkable(newFootX, tryFootY) && !this.checkObstacleCollision(newFootX, tryFootY)) {
        this.player.y = tryFootY;
      }

    }
    const walkPhase = isMoving ? 1 + (Math.floor(time / (isRunning ? 95 : 140)) % 8) : 0;
    const frameIndex = walkPhase * 8 + this.getIdleFrame(this.playerFacing);
    this.player.setFrame(frameIndex);
    this.dashRemaining = Math.max(0, this.dashRemaining - dt);

    // Sincroniza sombra projetada do sprite do personagem e rotação 3D vertical com a câmera
    this.playerShadow
      .setPosition(this.player.x, this.player.y)
      .setFrame(this.player.frame.name)
      .applyProjection(this.lightAngle, this.cameraRotation);
    this.player.setRotation(-this.cameraRotation);

    // ── 3. SISTEMA DE PROFUNDIDADE RELATIVO À CÂMERA (3D BILLBOARD SORTING) ──
    const playerDepth = computeScreenDepth(this.player.x, this.player.y, this.cameraRotation);
    this.player.setDepth(playerDepth);

    this.updateCombat(delta);

    // ── 4. ARBUSTOS INTERATIVOS: MEXER APENAS AO ENTRAR/SAIR + PARTÍCULAS ───
    const playerFeetX = this.player.x;
    const playerFeetY = this.player.y;
    const playerCx = Math.floor(playerFeetX / CHUNK_PIXELS);
    const playerCy = Math.floor(playerFeetY / CHUNK_PIXELS);
    const BUSH_RADIUS = 20;

    for (let dcy = -1; dcy <= 1; dcy++) {
      for (let dcx = -1; dcx <= 1; dcx++) {
        const chunk = this.loadedChunks.get(`${playerCx + dcx},${playerCy + dcy}`);
        if (!chunk) continue;

        for (const bushState of chunk.bushes) {
          const bush = bushState.image;
          if (Math.abs(bush.x - playerFeetX) > BUSH_RADIUS || Math.abs((bush.y - 8) - playerFeetY) > BUSH_RADIUS) {
            if (bushState.wasInRange) {
              this.rustleBush(bushState, moveX, moveY, false);
              bushState.wasInRange = false;
            }
            continue;
          }
          const bdx = bush.x - playerFeetX;
          const bdy = (bush.y - 8) - playerFeetY;
          const distSq = bdx * bdx + bdy * bdy;
          const inRange = distSq < BUSH_RADIUS * BUSH_RADIUS;
          const wasInRange = bushState.wasInRange;

          // Detecta ENTRADA (estava fora, agora dentro e se movendo)
          if (inRange && !wasInRange && isMoving) {
            this.rustleBush(bushState, moveX, moveY, true);
          }
          // Detecta SAÍDA (estava dentro, agora fora)
          else if (!inRange && wasInRange) {
            this.rustleBush(bushState, moveX, moveY, false);
          }

          bushState.wasInRange = inRange;
        }

        // O sprite completo da árvore desbota no espaço da tela rotacionada; a sombra permanece opaca.
        for (const tree of chunk.trees) {
          if (Math.abs(tree.x - playerFeetX) > 200 || Math.abs(tree.baseY - playerFeetY) > 240) {
            if (tree.wasFaded || tree.alpha !== 1) {
              tree.wasFaded = false;
              tree.alpha = smoothAlpha(tree.alpha, 1, dt);
              tree.image.setAlpha(tree.alpha);
            }
            continue;
          }
          const screenRel = worldDeltaToScreen(playerFeetX - tree.x, playerFeetY - tree.baseY, this.cameraRotation);
          const screenPlayerX = tree.x + screenRel.x;
          const screenPlayerY = tree.baseY + screenRel.y;
          const playerRect = {
            left: screenPlayerX - 10,
            right: screenPlayerX + 10,
            top: screenPlayerY - 60,
            bottom: screenPlayerY,
          };
          const targetFaded = shouldFade(playerRect, tree);
          tree.wasFaded = targetFaded;
          const targetAlpha = targetFaded ? 0.4 : 1;
          if (tree.alpha !== targetAlpha || tree.image.alpha !== targetAlpha) {
            tree.alpha = smoothAlpha(tree.alpha, targetAlpha, dt);
            tree.image.setAlpha(tree.alpha);
          }
        }

        // Oclusão de rochas grandes na frente do jogador (desbota suavemente para 0.4)
        for (const rock of chunk.rocks) {
          if (Math.abs(rock.x - playerFeetX) > 60 || Math.abs(rock.y - playerFeetY) > 60) {
            if (rock.alpha !== 1) {
              rock.alpha = smoothAlpha(rock.alpha, 1, dt);
              rock.image.setAlpha(rock.alpha);
            }
            continue;
          }
          const screenRel = worldDeltaToScreen(playerFeetX - rock.x, playerFeetY - rock.y, this.cameraRotation);
          const isOccluding = Math.abs(screenRel.x) < 18 &&
            screenRel.y < 0 &&
            screenRel.y > -32;
          const targetAlpha = isOccluding ? 0.4 : 1;
          if (rock.alpha !== targetAlpha || rock.image.alpha !== targetAlpha) {
            rock.alpha = smoothAlpha(rock.alpha, targetAlpha, dt);
            rock.image.setAlpha(rock.alpha);
          }
        }
      }
    }

    // ── 5. CARREGAMENTO CONTÍNUO DE CHUNKS AO REDOR DO JOGADOR ──────────────
    this.updateVisibleChunks();

    // Time-sliced loading: processa até 4 novos chunks por frame para evitar bordas pretas
    for (let i = 0; i < 4 && this.loadQueue.length > 0; i++) {
      const next = this.loadQueue.shift();
      if (next && !this.loadedChunks.has(`${next.cx},${next.cy}`)) {
        this.loadChunk(next.cx, next.cy);
      }
    }

    // ── 6. ATUALIZAÇÃO DO MINIMAPA ──────────────────────────────────────────
    this.updateMinimap(time);
  }
}
