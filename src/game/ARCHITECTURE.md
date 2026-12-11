# Game code map

The game follows a small **composition-root + systems + actors** structure. `TerrainScene` wires the world together; reusable rules live outside the scene, and content tuning stays in data files.

## Where code belongs

| Folder | Responsibility | Examples |
| --- | --- | --- |
| `scenes/` | Phaser lifecycle and world composition | `TerrainScene`, `BootScene` |
| `controllers/` | Coordinate a player-facing flow across systems | `PlayerCombatController` |
| `entities/` | Runtime state and behavior of world actors | `EnemyActor`, `NpcActor` |
| `systems/` | Reusable game rules and mechanics | combat, progression, quests, navigation, knockback |
| `config/` | Tunable, data-driven game content | attacks, quests, enemy profiles, movement, biomes |
| `types/` | Contracts shared across layers | combat/quest/enemy data, world coordinates |

## Extension paths

- **Add an enemy variant:** add a profile to `config/enemies.ts`; keep tuning in `EnemyDefinition`. The shared `EnemyActor` uses the same FSM and movement rules.
- **Add a player attack:** define stats in `config/combat.ts`, animation timing/effect tuning in `config/attackPresentations.ts`, and route input through `PlayerCombatController`. Register new textures/animations in `BootScene` and `TerrainScene.createCombatAnimations`.
- **Change movement or dash:** tune locomotion in `PlayerMovementController`; terrain collision remains supplied by the scene.
- **Add a quest:** define its content in `config/quests.ts`; `QuestManager` handles state/progress, while the scene connects quest events to NPCs, rewards, and the HUD.

## Dependency rule

Content config and shared types do not depend on Phaser scenes or actors. Controllers coordinate systems through explicit context callbacks. Actors receive world queries and actions through update contexts instead of reaching into `TerrainScene`. Keep rendering/world streaming in the scene; move gameplay rules into a system when they need reuse or independent tuning.
