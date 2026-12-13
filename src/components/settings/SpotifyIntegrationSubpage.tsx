import React from 'react';
import { LibrarySpotifyView } from '../library/LibrarySpotifyView';

interface SpotifyIntegrationSubpageProps {
  onBack: () => void;
}

export const SpotifyIntegrationSubpage: React.FC<SpotifyIntegrationSubpageProps> = ({
  onBack,
}) => {
  return (
    <LibrarySpotifyView
      onBack={onBack}
      backLabel="Back to Account & integrations"
    />
  );
};
