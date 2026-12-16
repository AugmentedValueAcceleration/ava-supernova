// History + conversation persistence. Thin class that wraps the core HistoryManager
// and wires the webview-facing operations (list, load, delete, search, rename, pin,
// export, restore-last) without the rest of AvaViewProvider having to know about them.

import * as vscode from 'vscode';
import { Conversation, deriveConversationSurface, recordMessageTimes, conversationFromRecord } from '@ava/core';
import type { HistoryManager, ConversationSurface, Message } from '@ava/core';
import type { ExtToWebviewMessage } from './message-types.js';
import { buildUIMessages } from './helpers.js';

/** The rooms that keep a chat of their own, apart from the main one. */
export type RoomSurface = 'health' | 'learning' | 'design' | 'brainstorm';

/** The learning thread used before a course exists. */
export const LEARNING_LOBBY = '__lobby__';

/** One room thread: a course or a brainstorm each have their own. */
export function roomThreadKey(surface: RoomSurface, courseId?: string): string {
  if (surface === 'learning') return `learning:${courseId ?? LEARNING_LOBBY}`;
  return surface === 'brainstorm' ? `brainstorm:${courseId ?? '__none__'}` : surface;
}

/** Which brainstorm a Brainstorm-room transcript belongs to (its first turn says). */
export function brainstormIdOf(messages: Message[]): string | undefined {
  const first = messages.find((m) => m.role === 'user');
  return /This conversation IS brainstorm \[(\w+)\]/.exec(typeof first?.content === 'string' ? first.content : '')?.[1];
}

/** The room thread a saved chat reopens into. Undefined for the main chat. */
function roomKeyOf(surface: ConversationSurface, messages: Message[]): string | undefined {
  if (surface === 'brainstorm') {
    const id = brainstormIdOf(messages);
    return id && roomThreadKey('brainstorm', id);
  }
  return surface === 'health' || surface === 'design' || surface === 'learning' ? roomThreadKey(surface) : undefined;
}

export interface HistoryCoordinatorDeps {
  context: vscode.ExtensionContext;
  historyManager: HistoryManager;
  postMessage: (message: ExtToWebviewMessage) => void;
  /** To the dashboard alone, where the rooms are — the sidebar has only the main chat. */
  postToRooms: (message: ExtToWebviewMessage) => void;
  /** Live getter so we see the current conversation even if it was swapped mid-session. */
  getConversation: () => Conversation | undefined;
  /** Replace the active conversation when loading from history. */
  /** `surface` says which room the thread belongs to. Absent = the main chat,
   *  which is what every existing caller means. */
  setConversation: (conversation: Conversation, surface?: ConversationSurface) => void;
  /** Reflect the outgoing session into memory before it's swapped out.
   *  Called on resume/load (a genuine session boundary) — NOT on delete,
   *  where the operator's intent is to discard the conversation. */
  reflectOutgoing?: () => void;
  /** Produce a fresh system prompt for a loaded conversation. */
  buildSystemPrompt: () => Promise<string>;
  /** Emit a context_usage event based on the current active conversation
   *  and model. Called after load/restore so the context bar reflects the
   *  loaded history instead of sitting at "awaiting first turn" until the
   *  user sends the next message. Owner computes used/limit/percent. */
  emitContextUsage?: () => void;
}

export class HistoryCoordinator {
  private readonly LAST_CONVERSATION_KEY = 'lastConversationId';
  /** Room thread → its chat, or null when the user cleared it. */
  private readonly ROOM_CONVERSATIONS_KEY = 'lastRoomConversations';

  constructor(private readonly deps: HistoryCoordinatorDeps) {}

  getLastConversationId(): string | undefined {
    return this.deps.context.globalState.get<string>(this.LAST_CONVERSATION_KEY);
  }

  /**
   * Persist the "reopen this one next time" pointer.
   *
   * Returns the promise — `globalState.update()` is asynchronous, and this
   * used to be fire-and-forget. The conversation itself is saved with an
   * awaited `saveConversation()`, so a window closed just after a turn kept
   * the transcript on disk but could lose the pointer to it: the chat was
   * still in history, it just never reopened. That is the intermittent
   * "starts a new chat each time" report — it depended on whether the write
   * flushed before the host was disposed.
   */
  setLastConversationId(id: string | undefined): Thenable<void> {
    return this.deps.context.globalState.update(this.LAST_CONVERSATION_KEY, id);
  }

  private roomPointers(): Record<string, string | null | undefined> {
    return this.deps.context.globalState.get<Record<string, string | null>>(this.ROOM_CONVERSATIONS_KEY) ?? {};
  }

  /** Remember which chat a room reopens. Null = the user cleared it. */
  setRoomConversationId(key: string, id: string | null): Thenable<void> {
    const pointers = this.roomPointers();
    if (pointers[key] === id) return Promise.resolve();
    return this.deps.context.globalState.update(this.ROOM_CONVERSATIONS_KEY, { ...pointers, [key]: id });
  }

  /**
   * The chat a room should reopen with, read from disk.
   *
   * Only the main chat was ever reopened: a room's thread lived in memory, so
   * closing the editor emptied every room while its chats sat safe in History
   * (16 Dec 2026 — a whole night's Creative Studio work looked deleted).
   *
   * A room with no record yet (every install before this) takes its newest
   * saved chat. Courses and brainstorms are not guessed at: a transcript does
   * not say which course it was.
   */
  async loadRoom(surface: RoomSurface, courseId?: string): Promise<Conversation | undefined> {
    const key = roomThreadKey(surface, courseId);
    let id: string | null | undefined = this.roomPointers()[key];
    if (id === undefined && (surface === 'design' || surface === 'health')) {
      id = (await this.deps.historyManager.listConversations(false)).find((c) => c.surface === surface)?.id;
    }
    if (!id) return undefined;
    const record = await this.deps.historyManager.resumeConversation(id);
    if (!record) {
      await this.setRoomConversationId(key, null);
      return undefined;
    }
    await this.setRoomConversationId(key, id);
    return conversationFromRecord(record, await this.deps.buildSystemPrompt());
  }

  /** Put a room's chat back on screen, in the room that asked for it. */
  showRoom(surface: RoomSurface, courseId: string | undefined, conversation: Conversation): void {
    const messages = conversation.getMessages();
    if (messages.length <= 1) return;
    const times = conversation.getMessageTimes();
    const timeOf = new Map(messages.map((m, i) => [m, times[i]] as const));
    this.deps.postToRooms({
      type: 'conversation_loaded',
      conversationId: conversation.id,
      title: '',
      messages: buildUIMessages(messages, (m) => timeOf.get(m)),
      surface,
      courseId,
      auto: true,
    });
  }

  /** A chat was deleted: no room may reopen it. Returns the rooms that had it. */
  async forgetInRooms(conversationId: string): Promise<string[]> {
    const keys = Object.entries(this.roomPointers()).filter(([, id]) => id === conversationId).map(([key]) => key);
    for (const key of keys) await this.setRoomConversationId(key, null);
    return keys;
  }

  async restoreLast(): Promise<void> {
    // If we already have a conversation with content, re-send it to the webview.
    const current = this.deps.getConversation();
    if (current) {
      const msgs = current.getMessages();
      if (msgs.length > 1) {
        const times = current.getMessageTimes();
        const timeOf = new Map(msgs.map((m, i) => [m, times[i]] as const));
        this.deps.postMessage({
          type: 'conversation_loaded',
          conversationId: current.id,
          title: '',
          messages: buildUIMessages(msgs, (m) => timeOf.get(m)),
        });
        return;
      }
    }

    // Otherwise try to restore the last active conversation from disk.
    let lastId = this.getLastConversationId();
    if (!lastId) return;

    let record = await this.deps.historyManager.resumeConversation(lastId);
    // Opening a room's chat from History used to make it the main chat's "last"
    // one. Hand it to its room, and reopen the newest main chat here.
    const roomKey = record && roomKeyOf(deriveConversationSurface(record.messages), record.messages);
    if (roomKey) {
      if (this.roomPointers()[roomKey] === undefined) await this.setRoomConversationId(roomKey, lastId);
      lastId = (await this.deps.historyManager.listConversations(false)).find((c) => c.surface === 'main')?.id;
      await this.setLastConversationId(lastId);
      if (!lastId) return;
      record = await this.deps.historyManager.resumeConversation(lastId);
    }
    if (!record) {
      // Conversation was deleted — clear the stale reference.
      this.setLastConversationId(undefined);
      return;
    }

    // Stale primers dropped, system prompt refreshed, saved times and the
    // compaction boundary kept — in core, the same way the IDE restores
    // (1 Dec 2026). The stale [Memory Brief] blobs were saved as role:'user'
    // on older transcripts; a fresh one is made next turn anyway.
    const conversation = conversationFromRecord(record, await this.deps.buildSystemPrompt());
    const messages = conversation.getMessages();
    const savedTimes = recordMessageTimes(record);

    // INTO THE ROOM IT CAME FROM, not the main chat.
    //
    // Every room saves into the same history folder, and restoring always
    // installed the thread as the MAIN conversation — so opening a health chat
    // from Conversations put a workout plan in the code chat, with the health
    // room still showing whatever it had. The surface is already derivable from
    // the scaffold tag every transcript carries; it just was not being used on
    // the way back in.
    const surface = deriveConversationSurface(messages);
    this.deps.setConversation(conversation, surface);

    this.deps.postMessage({
      type: 'conversation_loaded',
      conversationId: record.id,
      title: record.title,
      messages: buildUIMessages(messages, (m) => savedTimes.get(m)),
      // Tags the payload so the dashboard renders it in that room's chat
      // rather than the main one. Without it the thread lands host-side in the
      // right lane and visibly in the wrong one.
      surface,
    });

    // Recompute the context bar from the restored messages so users don't
    // see "awaiting first turn" on a conversation with real content.
    this.deps.emitContextUsage?.();
  }

  async sendList(): Promise<void> {
    try {
      const conversations = await this.deps.historyManager.listConversations(false);
      this.deps.postMessage({ type: 'history_list', conversations });
    } catch (err) {
      // Never leave the chat's historyLoading gate stuck: a failed list read must
      // STILL send history_list (empty) so the panel unlocks. Conversations aren't
      // lost — the user can reopen the sidebar to retry once the transient error
      // clears. Previously this threw and the caller swallowed it, trapping the
      // chat on the "Loading your account and chat history…" spinner forever.
      console.warn(`[history] sendList failed, sending empty list to unblock the chat: ${err instanceof Error ? err.message : err}`);
      this.deps.postMessage({ type: 'history_list', conversations: [] });
    }
  }

  async load(conversationId: string): Promise<void> {
    const record = await this.deps.historyManager.resumeConversation(conversationId);
    if (!record) {
      console.warn(`[history] load: conversation ${conversationId} not found on disk`);
      this.deps.postMessage({ type: 'error', message: 'Conversation not found.' });
      return;
    }

    // Switching to a different conversation ends the current one — reflect it
    // into memory before swapping it out.
    this.deps.reflectOutgoing?.();

    // Refresh the system prompt, but never let a failure here abort the load
    // — a thrown buildSystemPrompt() used to swallow the whole click, so the
    // chat appeared to do nothing. Fall back to the stored system message.
    let systemPrompt: string | undefined;
    try {
      systemPrompt = await this.deps.buildSystemPrompt();
    } catch (err) {
      console.warn(`[history] load: buildSystemPrompt failed, keeping stored system message: ${err instanceof Error ? err.message : err}`);
    }
    // Same restore as restoreLast and the IDE (core, 1 Dec 2026). This path
    // used to drop the compaction boundary, so a chat opened from History was
    // summarised again from the top on its first turn.
    const conversation = conversationFromRecord(record, systemPrompt);
    const messages = conversation.getMessages();
    const savedTimes = recordMessageTimes(record);

    // INTO THE ROOM IT CAME FROM. This is the path a History click takes; the
    // reload path (restoreLast, above) does the same. Getting it into only one
    // of the two is exactly the mistake that made this look fixed when it was
    // not — clicking a health conversation installed it as the MAIN thread and
    // rendered it in the main chat.
    const surface = deriveConversationSurface(messages);
    this.deps.setConversation(conversation, surface);

    // Awaited — see setLastConversationId. Picking a chat from history and
    // then closing the window is exactly the case where an unflushed pointer
    // write sends you back to a new chat next launch. A room's chat is that
    // room's to reopen, never the main chat's.
    const roomKey = roomKeyOf(surface, messages);
    if (roomKey) await this.setRoomConversationId(roomKey, record.id);
    else await this.setLastConversationId(record.id);

    // The SURFACE is logged too. Without it, a conversation restoring into the
    // wrong place was untraceable from the output channel — the log said it
    // loaded and nothing said where it went.
    console.log(`[history] loaded conversation ${record.id}: ${record.messages.length} messages, surface=${surface} (${record.messages.length - messages.length} stale primer(s) dropped)`);
    this.deps.postMessage({
      type: 'conversation_loaded',
      conversationId: record.id,
      title: record.title,
      messages: buildUIMessages(messages, (m) => savedTimes.get(m)),
      // Without this the dashboard has no way to know which chat to render it
      // in, and every restore falls through to the main one.
      surface,
    });

    // Refresh the context bar now that a potentially-large history is loaded.
    this.deps.emitContextUsage?.();
  }

  async delete(conversationId: string): Promise<void> {
    await this.deps.historyManager.deleteConversation(conversationId);

    // If the operator deleted the conversation currently loaded in the
    // chat panel, OR cleared history entirely (last conv just removed),
    // reset the active conversation. Otherwise the chat keeps rendering
    // a conv that no longer exists in storage — no auto-save target,
    // mismatched lastConversationId, stale state on next session restore.
    const current = this.deps.getConversation();
    const isCurrent = current?.id === conversationId;
    const remaining = await this.deps.historyManager.listConversations(false);
    const allCleared = remaining.length === 0;

    if (isCurrent || allCleared) {
      // Wipe the lastConversationId pointer first so a session restore
      // doesn't try to resume the deleted record.
      this.setLastConversationId(undefined);
      // Build a fresh Conversation with a new system prompt and swap it in.
      const fresh = new Conversation();
      fresh.setSystemPrompt(await this.deps.buildSystemPrompt());
      this.deps.setConversation(fresh);
      // Tell the webview to reset the chat surface.
      this.deps.postMessage({ type: 'chat_cleared' });
      // Refresh context bar so the operator doesn't see the old usage
      // figure floating against an empty conversation.
      this.deps.emitContextUsage?.();
    }

    // Always send the updated list — the chat-history page needs to
    // refresh either way.
    this.deps.postMessage({ type: 'history_list', conversations: remaining });
  }

  async search(query: string): Promise<void> {
    const results = await this.deps.historyManager.searchConversations(query, false);
    this.deps.postMessage({ type: 'history_search_results', conversations: results });
  }

  async rename(conversationId: string, newTitle: string): Promise<void> {
    await this.deps.historyManager.renameConversation(conversationId, newTitle);
    await this.sendList();
  }

  async pin(conversationId: string, pinned: boolean): Promise<void> {
    await this.deps.historyManager.pinConversation(conversationId, pinned);
    await this.sendList();
  }

  async export(conversationId: string, format: 'markdown' | 'json'): Promise<void> {
    const content = await this.deps.historyManager.exportConversation(conversationId, format);
    if (!content) {
      this.deps.postMessage({ type: 'error', message: 'Failed to export conversation.' });
      return;
    }
    const ext = format === 'json' ? 'json' : 'md';
    const defaultUri = vscode.Uri.file(`conversation-export.${ext}`);
    const uri = await vscode.window.showSaveDialog({
      defaultUri,
      filters: format === 'json' ? { 'JSON': ['json'] } : { 'Markdown': ['md'] },
    });
    if (uri) {
      await vscode.workspace.fs.writeFile(uri, Buffer.from(content, 'utf-8'));
      vscode.window.showInformationMessage(`Conversation exported to ${uri.fsPath}`);
    }
  }
}
