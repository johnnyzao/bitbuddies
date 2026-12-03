import type { ArtModule } from './api';
import { bitbuddiesAppearance } from './character/cast';
import { drawOfficeBoard, drawOfficeClock, drawOfficeScreen, drawOfficeWindow, officeFootballLance } from './office-displays';
import { officeFurnitureSprites } from './office-furniture';
import { officeIconSprite } from './office-icons';
import { officeAvatarCanvas, officeCharacterSprite, officePoseDuration, officePoseFrames } from './office-portraits';
import { drawOfficeFloor, drawOfficeRug, drawOfficeSouthWall, drawOfficeWallFace, drawOfficeWallTop } from './office-surfaces';
import { roomTheme } from './theme';

/** Local office art. World visits continue to use their separate art path. */
export const officeArt: ArtModule = {
  appearanceFromSeed: bitbuddiesAppearance,
  characterSprite: officeCharacterSprite,
  avatarCanvas: officeAvatarCanvas,
  poseFrameCount: officePoseFrames,
  poseFrameDuration: officePoseDuration,
  furnitureSprites: officeFurnitureSprites,
  drawFloor: drawOfficeFloor,
  drawRug: drawOfficeRug,
  drawWallFace: drawOfficeWallFace,
  drawWallTop: drawOfficeWallTop,
  drawSouthWall: drawOfficeSouthWall,
  drawScreen: drawOfficeScreen,
  drawBoard: drawOfficeBoard,
  drawWindowView: drawOfficeWindow,
  drawClock: drawOfficeClock,
  footballLance: officeFootballLance,
  iconSprite: officeIconSprite,
  roomTheme,
};
