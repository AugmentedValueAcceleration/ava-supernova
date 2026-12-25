import { createContext } from 'react';

/** True inside the Creative Studio's chat, where a failed step shows a plain
 *  message instead of the printed error (his ask, 25 Dec 2026). The main chat
 *  keeps the full error: people who are coding need to read it. */
export const StudioRoomContext = createContext(false);
