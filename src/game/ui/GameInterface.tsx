import React, { useEffect, useRef, useState } from 'react';
import { EventBus } from '../EventBus';
import type { DialoguePayload } from '../types/quest';
import type { GameHudState } from '../types/gameHud';
import type { AttributeId } from '../systems/playerProgression';
import './gameInterface.css';

const STAT_ROWS: readonly {
  id: AttributeId;
  label: string;
  effect: string;
  icon: string;
}[] = [
  { id: 'defense', label: 'DEFESA', effect: '+20 vida máxima', icon: '/assets/ui/generated/icon-shield.png' },
  { id: 'stamina', label: 'ESTAMINA', effect: '+25 reserva · dash mais rápido', icon: '/assets/ui/generated/icon-lightning.png' },
  { id: 'strength', label: 'FORÇA', effect: '+5 dano físico', icon: '/assets/ui/skills/soco.png' },
  { id: 'magic', label: 'MAGIA', effect: '+6 dano mágico · grimório necessário', icon: '/assets/ui/generated/icon-lightning.png' },
];

function percent(value: number, maximum: number): number {
  if (maximum <= 0) return 0;
  return Math.max(0, Math.min(100, (value / maximum) * 100));
}

function Meter({ label, icon, value, maximum, tone }: {
  label: string;
  icon: string;
  value: number;
  maximum: number;
  tone: 'health' | 'stamina' | 'mana' | 'xp';
}): React.JSX.Element {
  const amount = percent(value, maximum);
  return (
    <div className={`hud-meter hud-meter--${tone}`}>
      <img className="hud-meter__icon" src={icon} alt="" aria-hidden="true" />
      <span className="hud-meter__label">{label}</span>
      <span className="hud-meter__value">{Math.ceil(value)}<i>/</i>{maximum}</span>
      <div
        className="hud-meter__track"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={maximum}
        aria-valuenow={Math.ceil(value)}
        style={{ '--meter-fill': `${amount}%` } as React.CSSProperties}
      >
        <span className="hud-meter__fill" />
      </div>
    </div>
  );
}

function PlayerPanel({ state, onOpenStats }: {
  state: GameHudState;
  onOpenStats: () => void;
}): React.JSX.Element {
  return (
    <section className="pixel-panel pixel-panel--blue player-panel" aria-label="Status do personagem">
      <div className="player-panel__top">
        <div className="level-badge" aria-label={`Nível ${state.level}`}>
          <span>LV</span>
          <strong>{String(state.level).padStart(2, '0')}</strong>
        </div>
        <div className="player-panel__identity">
          <span className="eyebrow">AVENTUREIRO</span>
          <strong>GRIMÓRIO <i>—</i> AUSENTE</strong>
        </div>
        <button className="square-action" type="button" onClick={onOpenStats} aria-label="Abrir atributos" title="Atributos">
          <img src="/assets/ui/generated/icon-shield.png" alt="" />
          {state.skillPoints > 0 && <span className="action-count">{state.skillPoints}</span>}
        </button>
      </div>
      <div className="player-panel__meters">
        <Meter label="VIDA" icon="/assets/ui/generated/icon-heart.png" value={state.health} maximum={state.maxHealth} tone="health" />
        <Meter label="ESTAMINA" icon="/assets/ui/generated/icon-lightning.png" value={state.stamina} maximum={state.maxStamina} tone="stamina" />
        <Meter label="MANA" icon="/assets/ui/generated/icon-lightning.png" value={state.mana} maximum={state.maxMana} tone="mana" />
        <Meter label="EXP" icon="/assets/ui/generated/icon-shield.png" value={state.xp} maximum={state.nextXp} tone="xp" />
      </div>
    </section>
  );
}

function QuestTracker({ state }: { state: GameHudState }): React.JSX.Element {
  const { quest } = state;
  const count = Math.min(quest.goal, 8);

  return (
    <section className="pixel-panel pixel-panel--parchment quest-panel" aria-label="Missão atual">
      <div className="quest-panel__heading">
        <span className="eyebrow">CONTRATO ATIVO</span>
        <span className="quest-status-dot quest-status-dot--active" aria-hidden="true" />
      </div>
      <strong className="quest-panel__title">{quest.title}</strong>
      <div className="quest-panel__progress">
        <div className="quest-pips" aria-label={`${quest.progress} de ${quest.goal}`}>
          {Array.from({ length: count }, (_, index) => (
            <span key={index} className={index < quest.progress ? 'quest-pip is-filled' : 'quest-pip'} />
          ))}
        </div>
        <strong>{quest.progress}/{quest.goal}</strong>
      </div>
      <span className="quest-panel__hint">DERROTE {quest.targetName.toLocaleUpperCase('pt-BR')}</span>
    </section>
  );
}

function MinimapSurface({ minimap, large = false }: {
  minimap: GameHudState['minimap'];
  large?: boolean;
}): React.JSX.Element {
  const markers = minimap.markers.filter((marker) => marker.kind !== 'player');
  const npcCount = markers.filter((marker) => marker.kind === 'npc').length;
  const enemyCount = markers.filter((marker) => marker.kind === 'enemy').length;

  return (
    <div
      className={`minimap-surface${large ? ' minimap-surface--large' : ''}`}
      role="img"
      aria-label={`Área próxima. ${npcCount} NPCs e ${enemyCount} inimigos. Jogador marcado em branco.`}
      style={{ '--minimap-grid-size': minimap.gridSize } as React.CSSProperties}
    >
      <div className="minimap-grid" aria-hidden="true">
        {minimap.cells.map((color, index) => (
          <span key={index} className="minimap-cell" style={{ backgroundColor: color }} />
        ))}
      </div>
      <div className="minimap-markers" aria-hidden="true">
        {minimap.markers.map((marker) => (
          <span
            key={marker.id}
            className={`minimap-marker minimap-marker--${marker.kind}`}
            style={{
              left: `${marker.x}%`,
              top: `${marker.y}%`,
              ...(marker.headingDegrees === undefined ? {} : { transform: `translate(-50%, -50%) rotate(${marker.headingDegrees}deg)` }),
            }}
          />
        ))}
      </div>
    </div>
  );
}

function Minimap({ state, onOpen }: { state: GameHudState; onOpen: () => void }): React.JSX.Element {
  return (
    <section className="pixel-panel pixel-panel--blue minimap-panel" aria-label="Minimapa">
      <header className="minimap-heading">
        <span>MAPA</span>
        <button className="minimap-open-button" type="button" onClick={onOpen} aria-label="Abrir mapa, tecla M">M</button>
      </header>
      <MinimapSurface minimap={state.minimap} />
    </section>
  );
}

function MapDialog({ state, onClose }: { state: GameHudState; onClose: () => void }): React.JSX.Element {
  return (
    <div className="modal-scrim map-scrim" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="pixel-panel pixel-panel--blue map-dialog" role="dialog" aria-modal="true" aria-labelledby="map-title">
        <header className="map-dialog__heading">
          <div><span className="eyebrow">MAPA LOCAL</span><h2 id="map-title">VILAREJO</h2></div>
          <button className="close-button" type="button" onClick={onClose} aria-label="Fechar mapa">×</button>
        </header>
        <MinimapSurface minimap={state.minimap} large />
        <div className="map-legend">
          <span><i className="map-legend__player" />VOCÊ</span>
          <span><i className="map-legend__npc" />NPC</span>
          <span><i className="map-legend__enemy" />INIMIGO</span>
        </div>
        <footer className="map-dialog__footer">M / ESC FECHA</footer>
      </section>
    </div>
  );
}

function SkillSlots({ state }: { state: GameHudState }): React.JSX.Element {
  return (
    <div className="skill-slots">
      {state.skills.map((skill, index) => (
        <button
          key={skill.id}
          className={`pixel-panel pixel-panel--blue skill-slot${skill.unlocked ? '' : ' is-locked'}${state.selectedSkill === index ? ' is-selected' : ''}`}
          type="button"
          disabled={!skill.unlocked}
          onClick={() => {
            EventBus.emit('select-skill', index);
            EventBus.emit('use-skill', index);
          }}
          title={skill.unlocked ? `${skill.name} · ${skill.staminaCost} estamina` : `${skill.name} · maestria ${skill.unlockAtMastery}`}
          aria-label={skill.unlocked ? `${skill.name}, tecla ${skill.key}, ${skill.staminaCost} de estamina` : `${skill.name} bloqueado, requer maestria ${skill.unlockAtMastery}`}
        >
          <span className="keycap">{skill.key}</span>
          <img src={skill.icon} alt="" />
          {!skill.unlocked && <span className="skill-lock">M{skill.unlockAtMastery}</span>}
          {skill.unlocked && skill.cooldownRemainingMs > 0 && (
            <span className="skill-cooldown" style={{ '--cooldown': `${percent(skill.cooldownRemainingMs, skill.cooldownDurationMs)}%` } as React.CSSProperties} />
          )}
          <span className="skill-mastery">{skill.mastery}</span>
        </button>
      ))}
    </div>
  );
}

function SkillBar({ state }: { state: GameHudState }): React.JSX.Element {
  const activeStyle = state.selectedStyleId !== null;
  const style = state.styles.find((item) => item.id === state.selectedStyleId);

  return (
    <>
      <section className="skill-dock" aria-label="Barra de habilidades">
        {!activeStyle ? (
          <button
            className="pixel-panel pixel-panel--blue style-slot"
            type="button"
            onClick={() => EventBus.emit('toggle-style', state.styles[0]?.id ?? 'unarmed')}
            aria-label="Selecionar combate corpo a corpo, tecla 1"
          >
            <span className="keycap">1</span>
            <img src={style?.icon ?? '/assets/ui/skills/soco.png'} alt="" />
            <span className="style-slot__label">PUNHOS</span>
            <span className="style-slot__hint">SELECIONAR</span>
          </button>
        ) : (
          <button
            className="pixel-panel pixel-panel--blue style-mark"
            type="button"
            onClick={() => EventBus.emit('toggle-style', state.selectedStyleId)}
            aria-label={`Desselecionar ${style?.name ?? 'combate corpo a corpo'}, tecla 1`}
            title="Tecla 1 · guardar habilidade"
          >
            <span className="keycap">1</span>
            <img src={style?.icon ?? '/assets/ui/skills/soco.png'} alt="" />
          </button>
        )}
      {activeStyle && <SkillSlots state={state} />}
      </section>
    </>
  );
}

function InteractionPrompt({ name }: { name: string }): React.JSX.Element {
  return (
    <button
      className="interaction-prompt"
      type="button"
      onClick={() => EventBus.emit('talk-to-village-leader')}
      aria-label={`Conversar com ${name}, tecla E`}
    >
      <span className="keycap">E</span>
      <span>FALAR</span>
      <i>{name}</i>
    </button>
  );
}

function AttributeDialog({ state, onClose }: {
  state: GameHudState;
  onClose: () => void;
}): React.JSX.Element {
  return (
    <div className="modal-scrim" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="pixel-panel pixel-panel--parchment attribute-dialog" role="dialog" aria-modal="true" aria-labelledby="attributes-title">
        <header className="dialog-heading">
          <div>
            <span className="eyebrow">PROGRESSÃO</span>
            <h2 id="attributes-title">ATRIBUTOS</h2>
          </div>
          <button className="close-button" type="button" onClick={onClose} aria-label="Fechar atributos">×</button>
        </header>
        <div className="points-ribbon"><strong>{state.skillPoints}</strong><span>PONTOS DISPONÍVEIS</span></div>
        <div className="attribute-list">
          {STAT_ROWS.map((stat) => (
            <div className="attribute-row" key={stat.id}>
              <img src={stat.icon} alt="" />
              <div className="attribute-row__name"><strong>{stat.label}</strong><span>{stat.effect}</span></div>
              <strong className="attribute-row__value">{state.stats[stat.id]}</strong>
              <button
                className="add-stat-button"
                type="button"
                disabled={state.skillPoints <= 0}
                aria-label={`Adicionar ponto em ${stat.label.toLocaleLowerCase('pt-BR')}`}
                onClick={() => EventBus.emit('spend-stat', stat.id)}
              >+
              </button>
            </div>
          ))}
        </div>
        <footer className="dialog-footer"><span>GANHE PONTOS AO SUBIR DE NÍVEL</span><span>ESC FECHA</span></footer>
      </section>
    </div>
  );
}

function DialogueDialog({ payload, onClose }: {
  payload: DialoguePayload;
  onClose: () => void;
}): React.JSX.Element {
  const [typing, setTyping] = useState<{ text: string; revealed: number }>({ text: '', revealed: 0 });
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let current = 0;
    const timer = window.setInterval(() => {
      current = Math.min(payload.text.length, current + 1);
      setTyping({ text: payload.text, revealed: current });
      if (current >= payload.text.length) window.clearInterval(timer);
    }, 24);
    return () => window.clearInterval(timer);
  }, [payload.text]);

  const revealed = reduceMotion ? payload.text.length : typing.text === payload.text ? typing.revealed : 0;
  const completeText = revealed >= payload.text.length;
  return (
    <div className="modal-scrim modal-scrim--dialogue">
      <section className="pixel-panel pixel-panel--parchment dialogue-dialog" role="dialog" aria-modal="true" aria-labelledby="dialogue-speaker">
        <div className="dialogue-speaker">
          <div className="speaker-portrait"><img src={payload.speakerIcon} alt="" /></div>
          <div><span className="eyebrow">VILAREJO</span><h2 id="dialogue-speaker">{payload.speaker}</h2></div>
          <button className="close-button" type="button" onClick={onClose} aria-label="Fechar conversa">×</button>
        </div>
        <p className="dialogue-copy" aria-live="polite">{payload.text.slice(0, revealed)}{!completeText && <span className="type-caret" aria-hidden="true">▌</span>}</p>
        <div className="dialogue-meta">
          <span>{payload.questStatus === 'active' ? `${payload.progress}/${payload.goal} DERROTADOS` : `RECOMPENSA · ${payload.reward.experience} EXP · ${payload.reward.skillPoints} PONTOS`}</span>
          <div className="dialogue-actions">
            {payload.canAccept && (
              <button className="pixel-button pixel-button--gold" type="button" onClick={() => EventBus.emit('accept-quest', payload.questId)}>
                ACEITAR <kbd>ENTER</kbd>
              </button>
            )}
            <button className="pixel-button" type="button" onClick={onClose}>{payload.canAccept ? 'AGORA NÃO' : 'FECHAR'}</button>
          </div>
        </div>
      </section>
    </div>
  );
}

export function GameInterface(): React.JSX.Element {
  const [state, setState] = useState<GameHudState | null>(null);
  const [dialogue, setDialogue] = useState<DialoguePayload | null>(null);
  const [notice, setNotice] = useState('');
  const [attributesOpen, setAttributesOpen] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  const noticeTimer = useRef<number | null>(null);

  useEffect(() => {
    const updateState = (next: GameHudState): void => setState(next);
    const updateDialogue = (next: DialoguePayload | null): void => setDialogue(next);
    const updateNotice = (message: string): void => {
      setNotice(message);
      if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current);
      noticeTimer.current = window.setTimeout(() => setNotice(''), 3200);
    };
    const requestState = (): void => { EventBus.emit('request-game-state'); };

    EventBus.on('game-state', updateState);
    EventBus.on('dialogue', updateDialogue);
    EventBus.on('notice', updateNotice);
    EventBus.on('terrain-ready', requestState);
    requestState();

    return () => {
      EventBus.off('game-state', updateState);
      EventBus.off('dialogue', updateDialogue);
      EventBus.off('notice', updateNotice);
      EventBus.off('terrain-ready', requestState);
      if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current);
      EventBus.emit('set-ui-modal-open', false);
    };
  }, []);

  useEffect(() => {
    if (!attributesOpen && !dialogue && !mapOpen) return;
    const closeOnEscape = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      if (dialogue) EventBus.emit('close-dialogue');
      else if (mapOpen) {
        setMapOpen(false);
        EventBus.emit('set-ui-modal-open', false);
      }
      else {
        setAttributesOpen(false);
        EventBus.emit('set-ui-modal-open', false);
      }
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [attributesOpen, dialogue, mapOpen]);

  useEffect(() => {
    const openMapWithKey = (event: KeyboardEvent): void => {
      if (event.key.toLocaleLowerCase() !== 'm' || event.repeat || dialogue || attributesOpen) return;
      event.preventDefault();
      setMapOpen((current) => {
        const next = !current;
        EventBus.emit('set-ui-modal-open', next);
        return next;
      });
    };
    window.addEventListener('keydown', openMapWithKey);
    return () => window.removeEventListener('keydown', openMapWithKey);
  }, [attributesOpen, dialogue]);

  const openAttributes = (): void => {
    if (dialogue) return;
    setAttributesOpen(true);
    EventBus.emit('set-ui-modal-open', true);
  };
  const closeAttributes = (): void => {
    setAttributesOpen(false);
    EventBus.emit('set-ui-modal-open', false);
  };
  const openMap = (): void => {
    if (attributesOpen || dialogue || mapOpen) return;
    setMapOpen(true);
    EventBus.emit('set-ui-modal-open', true);
  };
  const closeMap = (): void => {
    setMapOpen(false);
    EventBus.emit('set-ui-modal-open', false);
  };
  const closeDialogue = (): void => { EventBus.emit('close-dialogue'); };

  return (
    <div className="game-interface" aria-label="Interface do jogo">
      {state && (
        <>
          <PlayerPanel state={state} onOpenStats={openAttributes} />
          {state.quest.status === 'active' && <QuestTracker state={state} />}
          <Minimap state={state} onOpen={openMap} />
          <SkillBar state={state} />
          {state.nearNpc && !dialogue && <InteractionPrompt name={state.nearNpc.name} />}
        </>
      )}
      {notice && <div className="pixel-panel pixel-panel--parchment notice-toast" role="status" aria-live="polite">{notice}</div>}
      {state && attributesOpen && <AttributeDialog state={state} onClose={closeAttributes} />}
      {state && mapOpen && <MapDialog state={state} onClose={closeMap} />}
      {dialogue && <DialogueDialog payload={dialogue} onClose={closeDialogue} />}
    </div>
  );
}
