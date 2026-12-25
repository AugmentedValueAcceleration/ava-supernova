/**
 * What the GIMP and Blender rooms show when the app isn't on this computer (his
 * ask, 25 Dec 2026). It used to come out only at the first build, after they had
 * described the piece and agreed a brief. Pure: both apps' screens read this.
 */
export type RoomApp = 'gimp' | 'blender';

export const ROOM_APPS: Record<RoomApp, { name: string; url: string }> = {
  gimp: { name: 'GIMP', url: 'https://www.gimp.org/downloads/' },
  blender: { name: 'Blender', url: 'https://www.blender.org/download/' },
};

/** The steps for their system, as [locale key, English]. */
export function missingAppSteps(app: RoomApp, userAgent: string): Array<[string, string]> {
  const get: [string, string] = ['dash.studio.missing.step_get', 'Press “Get {app}”. The official download page opens in your browser.'];
  const back: [string, string] = ['dash.studio.missing.step_back', 'Come back here. Ava looks again by herself, or press “Check again”.'];
  if (/windows/i.test(userAgent)) {
    return [get, ['dash.studio.missing.step_win', 'Download the Windows installer, open it, and keep the choices it suggests.'], back];
  }
  if (/mac/i.test(userAgent)) {
    return [get,
      ['dash.studio.missing.step_mac', 'Download the macOS version, open it, and drag {app} into Applications. If there are two, pick the one for your chip: Apple menu, then “About This Mac”.'],
      ['dash.studio.missing.step_mac_open', 'Open {app} once, so your Mac allows it.'],
      back];
  }
  return [
    app === 'gimp'
      ? ['dash.studio.missing.step_linux_gimp', 'Install GIMP 3 from your Linux’s own software source. The Flatpak and Snap versions are sealed off, so Ava can’t work with them.']
      : ['dash.studio.missing.step_linux_blender', 'Install Blender from the download page, your Linux’s own software source, or as a Snap. The Flatpak version is sealed off, so Ava can’t work with it.'],
    back];
}
