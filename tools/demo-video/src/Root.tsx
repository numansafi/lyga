import React from 'react';
import { Composition } from 'remotion';
import { LygaDemo } from './LygaDemo';
import { LygaFolderSync, FOLDER_TOTAL_FRAMES } from './videos/LygaFolderSync';
import { LygaHeicToJpg, HEIC_TOTAL_FRAMES } from './videos/LygaHeicToJpg';
import { LygaOverview, HERO_TOTAL_FRAMES } from './videos/LygaOverview';
import { LygaSharedLinks, SHARED_TOTAL_FRAMES } from './videos/LygaSharedLinks';

export const RemotionRoot: React.FC = () => {
  return (
    <>
      <Composition
        id="LygaDemo"
        component={LygaDemo}
        durationInFrames={420}
        fps={30}
        width={1280}
        height={720}
      />
      <Composition
        id="LygaOverview"
        component={LygaOverview}
        durationInFrames={HERO_TOTAL_FRAMES}
        fps={30}
        width={1920}
        height={1080}
      />
      <Composition
        id="LygaHeicToJpg"
        component={LygaHeicToJpg}
        durationInFrames={HEIC_TOTAL_FRAMES}
        fps={30}
        width={1920}
        height={1080}
      />
      <Composition
        id="LygaFolderSync"
        component={LygaFolderSync}
        durationInFrames={FOLDER_TOTAL_FRAMES}
        fps={30}
        width={1920}
        height={1080}
      />
      <Composition
        id="LygaSharedLinks"
        component={LygaSharedLinks}
        durationInFrames={SHARED_TOTAL_FRAMES}
        fps={30}
        width={1920}
        height={1080}
      />
    </>
  );
};
