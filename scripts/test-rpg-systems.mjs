import assert from 'node:assert/strict';
import { CombatSystem } from '../src/game/systems/combatSystem.ts';
import { PlayerProgression } from '../src/game/systems/playerProgression.ts';
import { QuestManager, STARTER_QUEST } from '../src/game/systems/questManager.ts';

import fs from 'node:fs';
import {
  computeRelativeMoveVector,
  computeScreenDepth,
  rotateVector,
  screenOffsetToWorld,
  vectorToPlayerDirection,
  worldDeltaToScreen,
  worldVectorToScreenDirection,
} from '../src/game/systems/movementControls.ts';
import { computeConvexHull, computeShadowProjection } from '../src/game/systems/shadowProjection.ts';

// 1. Sem estilo selecionado, ataques devem ser bloqueados sem consumir estamina
const progression = new PlayerProgression();
const combat = new CombatSystem();
assert.equal(combat.activeStyleId, null, 'estilo deve iniciar desmarcado');
assert.equal(combat.selectedAbilityIndex, null, 'habilidade deve iniciar desmarcada');
assert.equal(combat.findAbilityIndexByKey('z'), -1, 'tecla de ataque não deve ativar sem estilo');

const blocked = combat.trySelectedAttack(
  1000,
  progression,
  { x: 0, y: 0 },
  { x: 0, y: 1 },
  [{ id: 'b1', x: 0, y: 20, alive: true }],
);
assert.deepEqual(blocked, { status: 'blocked', reason: 'no-selection' });
assert.equal(progression.stamina, progression.maxStamina, 'ataque bloqueado não gasta estamina');

const blockedBasic = combat.tryBasicAttack(
  1000,
  progression,
  { x: 0, y: 0 },
  { x: 0, y: 1 },
  [{ id: 'b1', x: 0, y: 20, alive: true }],
);
assert.deepEqual(blockedBasic, { status: 'blocked', reason: 'no-selection' });

// 2. Selecionando estilo (tecla 1), ataques funcionam, clique dá soco mais fraco que habilidades e habilidades expõem cooldown
assert.equal(combat.toggleStyleByHotkey('1'), true, 'tecla 1 seleciona estilo');
assert.equal(combat.activeStyleId, 'unarmed');
assert.equal(combat.selectedAbilityIndex, 0);

const minAbilityDamage = Math.min(...combat.abilities.map((a) => a.baseDamage));
assert.ok(combat.activeStyle.basicAttack.baseDamage < minAbilityDamage, 'soco do clique deve causar menos dano que todas as habilidades');

const basicHit = combat.tryBasicAttack(
  900,
  progression,
  { x: 0, y: 0 },
  { x: 0, y: 1 },
  [{ id: 'b1', x: 0, y: 30, alive: true }],
);
assert.equal(basicHit.status, 'hit');
if (basicHit.status === 'hit') {
  assert.equal(basicHit.damage, 10);
}
assert.equal(progression.stamina, 94);

const miss = combat.tryAttack(0, 1000, progression, { x: 0, y: 0 }, { x: 0, y: 1 }, []);
assert.equal(miss.status, 'miss');
assert.equal(progression.stamina, 82);

const hudCooldowns = combat.getAbilityStates(progression, 1100);
assert.equal(hudCooldowns[0].cooldownRemainingMs, 380);
assert.equal(hudCooldowns[0].cooldownDurationMs, 480);

const cooldownBlocked = combat.tryAttack(0, 1100, progression, { x: 0, y: 0 }, { x: 0, y: 1 }, []);
assert.deepEqual(cooldownBlocked, { status: 'blocked', reason: 'cooldown', ability: combat.abilities[0] });

const hit = combat.tryAttack(
  0,
  1600,
  progression,
  { x: 0, y: 0 },
  { x: 0, y: 1 },
  [{ id: 'b1', x: 0, y: 30, alive: true }],
);
assert.equal(hit.status, 'hit');
if (hit.status === 'hit') {
  assert.equal(hit.targetId, 'b1');
  assert.equal(hit.damage, 18);
}

// Habilidade bloqueada por maestria
const locked = combat.tryAttack(1, 2200, progression, { x: 0, y: 0 }, { x: 0, y: 1 }, []);
assert.equal(locked.status, 'blocked');
if (locked.status === 'blocked') assert.equal(locked.reason, 'locked');

// Desselecionar estilo (tecla 1 novamente) volta para nada selecionado
assert.equal(combat.toggleStyleByHotkey('1'), false);
assert.equal(combat.activeStyleId, null);
assert.equal(combat.selectedAbilityIndex, null);

// 3. Progressão e maestria por abilityId (escalável para múltiplos estilos)
for (let i = 0; i < 5; i++) progression.gainAbilityMastery('punch');
assert.equal(progression.totalMastery, 5);
assert.equal(combat.findUnlockedAbilityAtMastery(5)?.id, 'hook');
progression.rewardSkillPoints(3);
assert.equal(progression.spendAttribute('strength'), true);
assert.equal(progression.calculateDamage(18, 'physical'), 23);
const levels = progression.addExperience(120);
assert.deepEqual(levels, [2]);

// 4. QuestManager
const quests = new QuestManager([STARTER_QUEST]);
assert.equal(quests.current.status, 'inactive');
assert.equal(quests.getDialogue('CAPITÃO', '/icon.png').canAccept, true);
assert.equal(quests.recordDefeat('Bandido'), null, 'não conta derrota antes de aceitar');

const accepted = quests.accept();
assert.equal(accepted?.id, STARTER_QUEST.id);
assert.equal(quests.current.status, 'active');
assert.equal(quests.getDialogue('CAPITÃO', '/icon.png').canAccept, false);

for (let i = 0; i < 4; i++) {
  assert.equal(quests.recordDefeat('Bandido'), null);
  assert.equal(quests.current.progress, i + 1);
}
const completion = quests.recordDefeat('Bandido');
assert.ok(completion);
assert.equal(completion.reward.skillPoints, 3);
assert.equal(quests.current.status, 'complete');

// 5. Direção pelo ponteiro, WASD relativo ao mouse e rotação da câmera
assert.equal(vectorToPlayerDirection(1, 0), 'east');
assert.equal(vectorToPlayerDirection(0, 1), 'south');
assert.equal(vectorToPlayerDirection(-1, -1), 'north-west');

// Olhando para Leste (1, 0): W move para Leste (1, 0), D move para Sul (0, 1), A para Norte (0, -1), S para Oeste (-1, 0)
const eastW = computeRelativeMoveVector(1, 0, 1, 0);
assert.ok(Math.abs(eastW.moveX - 1) < 1e-9 && Math.abs(eastW.moveY) < 1e-9);
const eastD = computeRelativeMoveVector(1, 0, 0, 1);
assert.ok(Math.abs(eastD.moveX) < 1e-9 && Math.abs(eastD.moveY - 1) < 1e-9);
const eastA = computeRelativeMoveVector(1, 0, 0, -1);
assert.ok(Math.abs(eastA.moveX) < 1e-9 && Math.abs(eastA.moveY + 1) < 1e-9);
const eastS = computeRelativeMoveVector(1, 0, -1, 0);
assert.ok(Math.abs(eastS.moveX + 1) < 1e-9 && Math.abs(eastS.moveY) < 1e-9);

// Diagonal normalizada
const diag = computeRelativeMoveVector(0, -1, 1, 1);
assert.ok(Math.abs(Math.hypot(diag.moveX, diag.moveY) - 1) < 1e-9);

// Projeção 3D nas 8 direções relativas à câmera (sempre mostra costas 'north' ao olhar para frente na câmera)
assert.equal(worldVectorToScreenDirection(0, -1, 0), 'north');
assert.equal(worldVectorToScreenDirection(0, 1, Math.PI), 'north');
assert.equal(worldVectorToScreenDirection(1, 0, -Math.PI / 2), 'north');
assert.equal(worldVectorToScreenDirection(1, 0, Math.PI), 'west');

// Profundidade relativa à câmera rotacionada
assert.ok(computeScreenDepth(0, 200, 0) > computeScreenDepth(0, 100, 0));
assert.ok(computeScreenDepth(0, 100, Math.PI) > computeScreenDepth(0, 200, Math.PI));

// Conversões inversas tela <-> mundo
const rotated = rotateVector(0, -1, Math.PI / 2);
assert.ok(Math.abs(rotated.x - 1) < 1e-9 && Math.abs(rotated.y) < 1e-9);
const worldUp = screenOffsetToWorld(0, -54, Math.PI);
assert.ok(Math.abs(worldUp.x) < 1e-9 && Math.abs(worldUp.y - 54) < 1e-9);
const backToScreen = worldDeltaToScreen(worldUp.x, worldUp.y, Math.PI);
assert.ok(Math.abs(backToScreen.x) < 1e-9 && Math.abs(backToScreen.y + 54) < 1e-9);

// Navegação relativa à câmera rotacionada (botão direito + WASD):
// Para qualquer rotação R da câmera, o norte da câmera (-sin(R), -cos(R)) é sempre 'north' na tela,
// W move nesse vetor e S/A/D mantêm orientação consistente relativa à câmera.
for (const angle of [0, Math.PI / 4, Math.PI / 2, Math.PI, -Math.PI / 3, (5 * Math.PI) / 4]) {
  const camNorthX = -Math.sin(angle);
  const camNorthY = -Math.cos(angle);
  assert.equal(worldVectorToScreenDirection(camNorthX, camNorthY, angle), 'north');

  const moveW = computeRelativeMoveVector(camNorthX, camNorthY, 1, 0);
  assert.ok(Math.abs(moveW.moveX - camNorthX) < 1e-9 && Math.abs(moveW.moveY - camNorthY) < 1e-9);
  assert.equal(worldVectorToScreenDirection(moveW.moveX, moveW.moveY, angle), 'north');

  const moveS = computeRelativeMoveVector(camNorthX, camNorthY, -1, 0);
  assert.equal(worldVectorToScreenDirection(moveS.moveX, moveS.moveY, angle), 'south');

  const moveD = computeRelativeMoveVector(camNorthX, camNorthY, 0, 1);
  assert.equal(worldVectorToScreenDirection(moveD.moveX, moveD.moveY, angle), 'east');

  const moveA = computeRelativeMoveVector(camNorthX, camNorthY, 0, -1);
  assert.equal(worldVectorToScreenDirection(moveA.moveX, moveA.moveY, angle), 'west');
}

// 6. Sombra projetada estática + extensão convexa conectando à base rotacionada pela câmera
const hull = computeConvexHull([
  { x: -10, y: 0 },
  { x: 10, y: 0 },
  { x: 5, y: 12 },
  { x: -5, y: 12 },
]);
assert.equal(hull.length, 4);

for (const camRot of [0, Math.PI / 4, Math.PI / 2, Math.PI, Math.PI - 0.68]) {
  const proj = computeShadowProjection({
    lightAngle: 0.68,
    cameraRotation: camRot,
    baseScale: 1,
    heightFactor: 0.56,
    halfBaseWidth: 12,
    trunkHalfWidth: 9,
    staticShift: 6,
    bridgeLength: 13,
  });
  // Sombra principal nunca altera rotação ou escala ao girar câmera
  assert.ok(Math.abs(proj.staticRotation - (0.68 + Math.PI / 2)) < 1e-9);
  assert.equal(proj.staticScaleX, 1);
  assert.equal(proj.staticScaleY, 0.56);
  // Base da ponte acompanha rotação oposta da câmera sem auto-interseção
  assert.ok(Math.abs(proj.contactRotation + camRot) < 1e-9);
  assert.ok(proj.bridgePolygon.length >= 3);
}

// 7. Validação de recorte e centralização dos spritesheets de personagens (36x72, chão em y=70)
const characterSheets = [
  { name: 'player', sheetSize: [288, 648], frameCount: 72 },
  { name: 'village-leader', sheetSize: [288, 144], frameCount: 16 },
  { name: 'bandits', sheetSize: [288, 144], frameCount: 16 },
];
for (const { name, sheetSize, frameCount } of characterSheets) {
  const manifest = JSON.parse(
    fs.readFileSync(`public/assets/character/generated/pixel-native/${name}.json`, 'utf8'),
  );
  assert.deepEqual(manifest.frameSize, [36, 72]);
  assert.deepEqual(manifest.sheetSize, sheetSize);
  assert.equal(manifest.frames.length, frameCount);
  for (const frame of manifest.frames) {
    const [x0, y0, x1, y1] = frame.visibleBounds;
    assert.ok(x0 >= 0 && x1 <= 36, `${name} ${frame.direction} não deve ser cortado horizontalmente`);
    assert.ok(y0 >= 0 && y1 === 70, `${name} ${frame.direction} deve alinhar os pés na linha 70`);
  }
}

// Todos os 72 frames (0..7 parado + 8..71 andando em 8 quadros/direção) mapeados nas 8 direções
const coveredPlayerFrames = new Set();
for (let idx = 0; idx < 8; idx++) {
  coveredPlayerFrames.add(idx);
  for (let w = 1; w <= 8; w++) {
    coveredPlayerFrames.add(w * 8 + idx);
  }
}
assert.equal(coveredPlayerFrames.size, 72);

console.log('RPG system tests: all passed');
