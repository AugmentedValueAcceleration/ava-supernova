/** What Ava is told, every turn, when a making room's app is missing. Both hosts put it before the card. */
import { blenderMissingMessage, findBlender } from '../tools/blender/find-blender.js';
import { findGimp, gimpMissingMessage } from '../tools/gimp/find-gimp.js';

export interface RoomAppFinders { gimp?: () => Promise<unknown>; blender?: () => Promise<unknown> }

export async function missingAppLine(room: string | undefined, find: RoomAppFinders = {}): Promise<string> {
  if (room !== 'gimp' && room !== 'model') return '';
  const gimp = room === 'gimp';
  try {
    if (await (gimp ? find.gimp ?? findGimp : find.blender ?? findBlender)()) return '';
  } catch { return ''; }   // not being able to look is not the same as it being missing
  const name = gimp ? 'GIMP' : 'Blender';
  return `${name.toUpperCase()} IS NOT ON THIS COMPUTER, checked just now. ${gimp ? gimpMissingMessage() : blenderMissingMessage()} ` +
    `Say so FIRST, kindly and in a sentence or two: it is free, it takes a few minutes, and nothing can be made here without it. The room shows them a "Get ${name}" button and the steps. ` +
    `Offer to walk them through it, one step at a time, waiting after each. Don't research, propose a brief or paint anything until it is there; talking about their idea meanwhile is fine. You are told here the moment it is found, with no restart. `;
}
