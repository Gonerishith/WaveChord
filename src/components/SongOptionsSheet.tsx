import React from 'react';
import { useWaveChord } from '../context/WaveChordContext';
import { SongOptionsMenu } from './SongOptionsMenu';

interface SongOptionsSheetProps {
  isOpen: boolean;
  onClose: () => void;
  anchorY?: number | null;
}

export const SongOptionsSheet: React.FC<SongOptionsSheetProps> = ({
  isOpen,
  onClose,
  anchorY = null,
}) => {
  const { currentTrack, queue, preferences } = useWaveChord();

  return (
    <SongOptionsMenu
      track={isOpen ? currentTrack : null}
      anchorY={anchorY}
      context="nowPlaying"
      contextQueue={queue}
      forceDarkSurface={true}
      onClose={onClose}
      reduceMotion={Boolean(preferences.reduceMotion || preferences.reduceAnimation)}
    />
  );
};
