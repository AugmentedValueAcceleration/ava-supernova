// The open project's name, for the chat's task cards (30 Nov 2026): a
// suggested task says where it will land, the project's list or the personal
// one. Kept here rather than threaded through every message bubble. Set
// whenever the host sends the task list, which names the open project.

let openProject: string | null = null;

export function setOpenTaskProject(name: string | null): void {
  openProject = name;
}

export function getOpenTaskProject(): string | null {
  return openProject;
}
