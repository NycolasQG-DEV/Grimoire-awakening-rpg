import fs from 'node:fs';
import path from 'node:path';
import omggif from 'omggif';
import Jimp from 'jimp';

const ROOT_DIR = process.cwd();
const CHAR_DIR = path.join(ROOT_DIR, 'public', 'assets', 'character');
const YUNO_DIR = path.join(CHAR_DIR, 'yuno');
const YUNO_IDLE_DIR = path.join(YUNO_DIR, 'idle');
const YUNO_RUN_DIR = path.join(YUNO_DIR, 'running');

fs.mkdirSync(CHAR_DIR, { recursive: true });
fs.mkdirSync(YUNO_IDLE_DIR, { recursive: true });
fs.mkdirSync(YUNO_RUN_DIR, { recursive: true });

const DIRECTIONS = [
  'south',
  'south-west',
  'west',
  'north-west',
  'north',
  'north-east',
  'east',
  'south-east',
];

// 1. Carrega os 8 PNGs de Idle (64x64)
console.log('1. Lendo imagens de Idle...');
const idleImages = {};
for (const dir of DIRECTIONS) {
  let filePath = path.join(ROOT_DIR, `${dir}.png`);
  if (!fs.existsSync(filePath)) {
    filePath = path.join(YUNO_IDLE_DIR, `${dir}.png`);
  }
  if (!fs.existsSync(filePath)) {
    throw new Error(`Arquivo não encontrado: ${dir}.png`);
  }
  const img = await Jimp.read(filePath);
  idleImages[dir] = img;
  if (!fs.existsSync(path.join(YUNO_IDLE_DIR, `${dir}.png`))) {
    await img.writeAsync(path.join(YUNO_IDLE_DIR, `${dir}.png`));
  }
}

// 2. Extrai os frames dos GIFs de Corrida (96x96, 4 frames por direção)
console.log('2. Extraindo frames dos GIFs...');
function decodeGifFrames(gifPath) {
  const buf = fs.readFileSync(gifPath);
  const reader = new omggif.GifReader(buf);
  const frames = [];
  for (let f = 0; f < reader.numFrames(); f++) {
    const rgba = new Uint8Array(reader.width * reader.height * 4);
    reader.decodeAndBlitFrameRGBA(f, rgba);
    const jimg = new Jimp(reader.width, reader.height);
    jimg.bitmap.data = Buffer.from(rgba);
    frames.push(jimg);
  }
  return frames;
}

const runFrames = {};
const hasGifs = fs.existsSync(path.join(ROOT_DIR, 'correndo_running-4-frames_south.gif'));

if (hasGifs) {
  runFrames['south'] = decodeGifFrames(path.join(ROOT_DIR, 'correndo_running-4-frames_south.gif'));
  runFrames['north'] = decodeGifFrames(path.join(ROOT_DIR, 'correndo_running-4-frames_north.gif'));
  runFrames['east'] = decodeGifFrames(path.join(ROOT_DIR, 'correndo_running-4-frames_east.gif'));
  runFrames['north-east'] = decodeGifFrames(path.join(ROOT_DIR, 'correndo_running-4-frames_north-east.gif'));
  runFrames['north-west'] = decodeGifFrames(path.join(ROOT_DIR, 'correndo_running-4-frames_north-west.gif'));
  runFrames['south-east'] = decodeGifFrames(path.join(ROOT_DIR, 'correndo_running-4-frames_south-east.gif'));

  // West e South-West são o espelhamento horizontal exato de East e South-East
  runFrames['west'] = runFrames['east'].map((f) => f.clone().flip(true, false));
  runFrames['south-west'] = runFrames['south-east'].map((f) => f.clone().flip(true, false));

  // Salva os frames individuais cortados na pasta do personagem
  for (const dir of DIRECTIONS) {
    for (let f = 0; f < 4; f++) {
      const frameImg = runFrames[dir][f];
      await frameImg.writeAsync(path.join(YUNO_RUN_DIR, `${dir}_${f}.png`));
    }
  }
} else {
  // Carrega frames já extraídos em YUNO_RUN_DIR
  for (const dir of DIRECTIONS) {
    runFrames[dir] = [];
    for (let f = 0; f < 4; f++) {
      const framePath = path.join(YUNO_RUN_DIR, `${dir}_${f}.png`);
      runFrames[dir].push(await Jimp.read(framePath));
    }
  }
}

// 3. Monta a Spritesheet Unificada (96x96 por frame, 5 colunas x 8 linhas = 480 x 768 px)
console.log('3. Montando spritesheet unificada...');
const FRAME_W = 96;
const FRAME_H = 96;
const COLS = 5; // Col 0: Idle, Cols 1..4: Walk frames 0..3
const ROWS = DIRECTIONS.length; // 8
const sheet = new Jimp(COLS * FRAME_W, ROWS * FRAME_H, 0x00000000);

for (let r = 0; r < ROWS; r++) {
  const dir = DIRECTIONS[r];

  // Coluna 0: Idle (alinha o sprite 64x64 na base dos pés em y=80 e centro x=48)
  const idleImg = idleImages[dir];
  const idleFrame = new Jimp(FRAME_W, FRAME_H, 0x00000000);
  // Alinhamento: x = 48 - 32 = 16, y = 80 - 62 = 18
  idleFrame.composite(idleImg, 16, 18);
  sheet.composite(idleFrame, 0, r * FRAME_H);

  // Colunas 1..4: Walk frames 0..3
  for (let f = 0; f < 4; f++) {
    const walkFrame = runFrames[dir][f];
    sheet.composite(walkFrame, (f + 1) * FRAME_W, r * FRAME_H);
  }
}

const outSheetPath = path.join(CHAR_DIR, 'player.png');
await sheet.writeAsync(outSheetPath);
console.log(`Spritesheet salva em: ${outSheetPath} (480 x 768)`);

// 4. Cria Sombra Suave Dedicada para o Personagem (32 x 12 px)
console.log('4. Gerando sombra suave para o personagem...');
const shadowW = 32;
const shadowH = 12;
const shadow = new Jimp(shadowW, shadowH, 0x00000000);
const cx = (shadowW - 1) / 2;
const cy = (shadowH - 1) / 2;
const rx = shadowW / 2;
const ry = shadowH / 2;

for (let y = 0; y < shadowH; y++) {
  for (let x = 0; x < shadowW; x++) {
    const dx = (x - cx) / rx;
    const dy = (y - cy) / ry;
    const distSq = dx * dx + dy * dy;
    if (distSq <= 1.0) {
      // Gradiente suave do centro para a borda
      const dist = Math.sqrt(distSq);
      const alphaVal = Math.round(Math.max(0, (1 - dist * dist)) * 160);
      shadow.setPixelColor(Jimp.rgbaToInt(0, 0, 0, alphaVal), x, y);
    }
  }
}
const outShadowPath = path.join(CHAR_DIR, 'player-shadow.png');
await shadow.writeAsync(outShadowPath);
console.log(`Sombra salva em: ${outShadowPath} (32 x 12)`);

// 5. Remove os arquivos de lixo da raiz do repositório
console.log('5. Removendo arquivos temporários/lixo da raiz...');
const filesToRemove = [
  'correndo_running-4-frames_east.gif',
  'correndo_running-4-frames_north-east.gif',
  'correndo_running-4-frames_north-west.gif',
  'correndo_running-4-frames_north.gif',
  'correndo_running-4-frames_south-east.gif',
  'correndo_running-4-frames_south.gif',
  'east.png',
  'north-east.png',
  'north-west.png',
  'north.png',
  'south-east.png',
  'south-west.png',
  'south.png',
  'west.png',
];

for (const file of filesToRemove) {
  const p = path.join(ROOT_DIR, file);
  if (fs.existsSync(p)) {
    fs.unlinkSync(p);
    console.log(`Removido: ${file}`);
  }
}

console.log('Processamento concluído com sucesso!');
