import { useCallback, useEffect, useRef, useState } from 'react';
import { EventBus } from './EventBus';
import { DEFAULT_COMBAT_STYLES } from './systems/combatSystem';
import { ATTRIBUTE_DEFINITIONS } from './systems/playerProgression';
import { STARTER_QUEST, type DialoguePayload } from './systems/questManager';
import type { GameHudState } from './scenes/TerrainScene';
import './gameHud.css';

const initialState: GameHudState = {
  level: 1,
  xp: 0,
  nextXp: 100,
  health: 100,
  maxHealth: 100,
  stamina: 100,
  maxStamina: 100,
  quest: {
    status: 'inactive',
    id: STARTER_QUEST.id,
    title: STARTER_QUEST.title,
    targetName: STARTER_QUEST.targetName,
    goal: STARTER_QUEST.goal,
    progress: 0,
    reward: { ...STARTER_QUEST.reward },
  },
  styles: DEFAULT_COMBAT_STYLES.map((style) => ({
    id: style.id,
    name: style.name,
    hotkey: style.hotkey,
    icon: style.icon,
    active: false,
  })),
  selectedStyleId: null,
  skills: [],
  selectedSkill: null,
  skillPoints: 0,
  stats: { defense: 0, stamina: 0, strength: 0, magic: 0 },
  nearNpc: null,
};

export function GameHud() {
  const [hudSnapshot, setHudSnapshot] = useState<{ state: GameHudState; syncedAt: number }>({
    state: initialState,
    syncedAt: 0,
  });
  const [clockMs, setClockMs] = useState(0);
  const [attributesOpen, setAttributesOpen] = useState(false);
  const [dialogue, setDialogue] = useState<DialoguePayload | null>(null);
  const [typed, setTyped] = useState('');
  const [notice, setNotice] = useState('');
  const noticeTimerRef = useRef<number | null>(null);
  const state = hudSnapshot.state;

  const closeDialogue = useCallback(() => {
    EventBus.emit('close-dialogue');
    setDialogue(null);
  }, []);

  const acceptQuest = useCallback(() => {
    EventBus.emit('accept-quest', dialogue?.questId);
    setDialogue(null);
  }, [dialogue?.questId]);

  useEffect(() => {
    const onState = (next: GameHudState) => {
      const now = performance.now();
      setHudSnapshot({ state: next, syncedAt: now });
      setClockMs(now);
    };
    const onDialogue = (next: DialoguePayload | null) => {
      setDialogue(next);
      setTyped('');
    };
    const onNotice = (message: string) => {
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
      setNotice(message);
      noticeTimerRef.current = window.setTimeout(() => {
        setNotice('');
        noticeTimerRef.current = null;
      }, 2200);
    };

    EventBus.on('game-state', onState);
    EventBus.on('dialogue', onDialogue);
    EventBus.on('notice', onNotice);
    return () => {
      EventBus.off('game-state', onState);
      EventBus.off('dialogue', onDialogue);
      EventBus.off('notice', onNotice);
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
    };
  }, []);

  const hasActiveCooldown = state.skills.some((skill) => skill.cooldownRemainingMs > 0);
  useEffect(() => {
    if (!hasActiveCooldown) return;
    let rafId = 0;
    const step = () => {
      const now = performance.now();
      setClockMs(now);
      const elapsed = Math.max(0, now - hudSnapshot.syncedAt);
      const stillCooling = hudSnapshot.state.skills.some(
        (skill) => skill.cooldownRemainingMs - elapsed > 0,
      );
      if (stillCooling) {
        rafId = window.requestAnimationFrame(step);
      }
    };
    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [hasActiveCooldown, hudSnapshot]);

  useEffect(() => {
    if (!dialogue || typed.length >= dialogue.text.length) return;
    const timer = window.setTimeout(() => setTyped(dialogue.text.slice(0, typed.length + 1)), 24);
    return () => window.clearTimeout(timer);
  }, [dialogue, typed]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.repeat) return;
      const key = event.key.toLowerCase();

      if (dialogue) {
        event.preventDefault();
        event.stopPropagation();
        if (key === 'e' || key === 'enter') {
          if (dialogue.canAccept) acceptQuest();
          else closeDialogue();
        } else if (event.key === 'Escape') {
          closeDialogue();
        }
        return;
      }

      if (key === 'e' && state.nearNpc) {
        EventBus.emit('talk-to-npc');
        return;
      }

      if (key === 'p' && state.skillPoints > 0) {
        setAttributesOpen((open) => !open);
        return;
      }

      if (key === 'q') {
        EventBus.emit('request-dash');
        return;
      }

      const matchedStyle = state.styles.find((style) => style.hotkey.toLowerCase() === key);
      if (matchedStyle) {
        EventBus.emit('toggle-style', matchedStyle.id);
        return;
      }

      if (state.selectedStyleId !== null) {
        const matchedSkill = state.skills.some((skill) => skill.key.toLowerCase() === key);
        if (matchedSkill) {
          EventBus.emit('use-skill-key', key);
        }
      }
    };

    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dialogue, acceptQuest, closeDialogue, state.nearNpc, state.skillPoints, state.styles, state.selectedStyleId, state.skills]);

  const questPercent = state.quest.goal > 0
    ? Math.min(100, (state.quest.progress / state.quest.goal) * 100)
    : 0;

  return (
    <div className="game-hud">
      <section className="status-panel" aria-label="Status do jogador">
        <div className="status-heading">
          <span>NÍV. {state.level}</span>
          <span>EXP {state.xp}/{state.nextXp}</span>
        </div>
        <Meter label="HP" value={state.health} max={state.maxHealth} color="hp" />
        <Meter label="ST" value={state.stamina} max={state.maxStamina} color="st" />
        {state.skillPoints > 0 && (
          <button
            className="points-toggle"
            onClick={(event) => {
              event.currentTarget.blur();
              setAttributesOpen((open) => !open);
            }}
          >
            PONTOS {state.skillPoints} <kbd>P</kbd>
          </button>
        )}
      </section>

      {state.quest.status !== 'inactive' && (
        <section className="quest-panel" aria-label="Missão">
          <b>{state.quest.status === 'complete' ? 'MISSÃO CONCLUÍDA' : state.quest.title.toUpperCase()}</b>
          <span>
            {state.quest.status === 'complete'
              ? `+${state.quest.reward.skillPoints} PONTOS`
              : `${Math.min(state.quest.goal, state.quest.progress)} / ${state.quest.goal}`}
          </span>
          {state.quest.status === 'active' && (
            <div className="quest-track">
              <i style={{ width: `${questPercent}%` }} />
            </div>
          )}
        </section>
      )}

      {attributesOpen && (
        <section className="attribute-panel" aria-label="Atributos">
          <header>
            <b>PONTOS {state.skillPoints}</b>
            <button
              onClick={(event) => {
                event.currentTarget.blur();
                setAttributesOpen(false);
              }}
              aria-label="Fechar"
            >
              ×
            </button>
          </header>
          {ATTRIBUTE_DEFINITIONS.map(({ id, name }) => (
            <div className="attribute-row" key={id}>
              <span>{name} <small>{state.stats[id]}</small></span>
              <button
                disabled={state.skillPoints <= 0}
                onClick={(event) => {
                  event.currentTarget.blur();
                  EventBus.emit('spend-stat', id);
                }}
              >
                +
              </button>
            </div>
          ))}
        </section>
      )}

      <section className={`hotbar ${state.selectedStyleId ? 'expanded' : ''}`} aria-label="Hotbar">
        {state.selectedStyleId && state.skills.length > 0 && (
          <div className="skill-row">
            {state.skills.map((skill, index) => {
              const elapsedSinceSync = Math.max(0, clockMs - hudSnapshot.syncedAt);
              const remainingMs = Math.max(0, skill.cooldownRemainingMs - elapsedSinceSync);
              const cooldownRatio = skill.cooldownDurationMs > 0
                ? Math.min(1, remainingMs / skill.cooldownDurationMs)
                : 0;
              const isCooling = remainingMs > 0;
              return (
                <button
                  key={skill.id}
                  className={`skill-slot ${skill.unlocked ? 'unlocked' : 'locked'} ${isCooling ? 'cooling' : ''} ${state.selectedSkill === index ? 'current' : ''}`}
                  aria-label={`${skill.name}, tecla ${skill.key}, maestria ${skill.mastery}`}
                  title={skill.unlocked ? `${skill.name} · maestria ${skill.mastery}` : `Desbloqueia com ${skill.unlockAtMastery} de maestria`}
                  disabled={!skill.unlocked}
                  onClick={(event) => {
                    event.currentTarget.blur();
                    EventBus.emit('select-skill', index);
                  }}
                >
                  <img src={skill.icon} alt="" draggable="false" />
                  {isCooling && (
                    <>
                      <span
                        className="cooldown-fill"
                        style={{ height: `${cooldownRatio * 100}%` }}
                        aria-hidden="true"
                      />
                      <span className="cooldown-time" aria-hidden="true">
                        {(remainingMs / 1000).toFixed(1)}
                      </span>
                    </>
                  )}
                  <kbd>{skill.key}</kbd>
                </button>
              );
            })}
          </div>
        )}
        <div className="style-row">
          {state.styles.map((style) => (
            <button
              key={style.id}
              className={`style-slot ${style.active ? 'current' : ''}`}
              aria-label={`Selecionar ${style.name.toLowerCase()}, tecla ${style.hotkey}`}
              onClick={(event) => {
                event.currentTarget.blur();
                EventBus.emit('toggle-style', style.id);
              }}
            >
              <img src={style.icon} alt="" draggable="false" />
              <kbd>{style.hotkey}</kbd>
            </button>
          ))}
        </div>
      </section>

      <div className="control-hint">Botão direito gira câmera · WASD · SHIFT correr · Q esquiva · 1 golpes · Clique soco</div>
      {state.nearNpc && !dialogue && (
        <button
          type="button"
          className="interact-hint"
          onClick={(event) => {
            event.currentTarget.blur();
            EventBus.emit('talk-to-npc');
          }}
        >
          <img src={state.nearNpc.icon} alt="" /> <kbd>E</kbd>
        </button>
      )}
      {notice && <div className="notice">{notice}</div>}

      {dialogue && (
        <div className="dialogue-layer">
          <section className="dialogue-box" role="dialog" aria-modal="true">
            <img className="dialogue-face" src={dialogue.speakerIcon} alt="" />
            <div className="dialogue-copy">
              <b>{dialogue.speaker}</b>
              <p>{typed}<span className="caret">▌</span></p>
            </div>
            <div className="dialogue-actions">
              {dialogue.canAccept && (
                <button
                  onClick={(event) => {
                    event.currentTarget.blur();
                    acceptQuest();
                  }}
                >
                  ACEITAR <kbd>E</kbd>
                </button>
              )}
              <button
                onClick={(event) => {
                  event.currentTarget.blur();
                  closeDialogue();
                }}
              >
                FECHAR <kbd>ESC</kbd>
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

function Meter({ label, value, max, color }: { label: string; value: number; max: number; color: string }) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <div className={`meter ${color}`}>
      <span>{label}</span>
      <div><i style={{ width: `${pct}%` }} /></div>
    </div>
  );
}
