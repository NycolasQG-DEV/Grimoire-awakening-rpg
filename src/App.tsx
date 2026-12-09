import React from 'react';
import { PhaserGame } from './game/PhaserGame';
import { GameHud } from './game/GameHud';

export const App: React.FC = () => {
  return (
    <div style={{ position: 'relative', width: '100vw', height: '100vh', overflow: 'hidden' }}>
      <PhaserGame />
      <GameHud />
    </div>
  );
};

export default App;
