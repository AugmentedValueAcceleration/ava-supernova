/**
 * The script check: layer one of the guard, for Headless and MCP alike.
 *
 * It used to look for WORDS, and "socket" is Blender's own name for a node's
 * input, so ordinary material code was refused as network use: three times in
 * his real work (found 16 Dec 2026). Now comments and plain text are set aside
 * first, and the rules look for the import or the call itself.
 *
 * Because text is set aside, code hidden IN text has to be refused: exec, eval,
 * __import__ and importlib are the ways to run it, and a model never needs them.
 */

/** The script with comments and the insides of strings blanked out. f-strings keep theirs: they hold code. */
export function codeOnly(script: string): string {
  let out = '';
  let i = 0;
  while (i < script.length) {
    const c = script[i];
    if (c === '#') {
      while (i < script.length && script[i] !== '\n') i++;
      continue;
    }
    if (c === '"' || c === "'") {
      const prefix = /[A-Za-z]{0,2}$/.exec(script.slice(Math.max(0, i - 2), i))?.[0].toLowerCase() ?? '';
      const keep = prefix.includes('f') || prefix.includes('t');
      const quote = script.startsWith(c.repeat(3), i) ? c.repeat(3) : c;
      const start = i;
      i += quote.length;
      while (i < script.length && !script.startsWith(quote, i)) {
        if (quote.length === 1 && script[i] === '\n') break; // not closed on its line: not a string after all
        i += script[i] === '\\' ? 2 : 1;
      }
      i = Math.min(script.length, i + (script.startsWith(quote, i) ? quote.length : 0));
      out += keep ? script.slice(start, i) : quote + quote;
      continue;
    }
    out += c;
    i++;
  }
  return out;
}

const imports = (names: string) => new RegExp(`\\b(?:import\\s+(?:[\\w.]+(?:\\s+as\\s+\\w+)?\\s*,\\s*)*|from\\s+)(?:${names})\\b`);

// Each rule names WHY in words she can act on, so a refusal leads to a fix
// rather than a retry of the same thing.
const CODE_RULES: Array<{ re: RegExp; why: string }> = [
  { re: imports('subprocess|multiprocessing|pty'), why: 'it starts other programs' },
  { re: /\bsubprocess\s*\.|\bos\s*\.\s*(system|popen|exec\w*|spawn\w*|posix_spawn\w*|startfile|kill)\b/, why: 'it starts other programs' },
  { re: /\bfrom\s+os\s+import\s+[^\n;]*\b(system|popen|exec\w*|spawn\w*|startfile|kill)\b/, why: 'it starts other programs' },
  { re: imports('socket|urllib\\d?|requests|http|httpx|aiohttp|ftplib|smtplib|telnetlib|xmlrpc|webbrowser'), why: 'it uses the network' },
  { re: /\burllib\s*\.\s*request\b|\bsocket\s*\.\s*(socket|create_connection|getaddrinfo|gethostbyname)\b|\brequests\s*\.\s*(get|post|put|patch|delete|head|request|Session)\s*\(|\basyncio\s*\.\s*(open_connection|start_server)\b/, why: 'it uses the network' },
  { re: imports('ctypes|cffi|winreg|_winapi|msvcrt'), why: 'it reaches native code or the registry' },
  { re: /\b(ctypes|cffi|winreg|_winapi|msvcrt)\s*\./, why: 'it reaches native code or the registry' },
  { re: /(?<![\w.])(exec|eval|__import__)\s*\(|\bimportlib\b|\b__builtins__\b|(?<![\w.])compile\s*\(/, why: 'it runs code hidden in text' },
  { re: /\bbpy\.ops\.wm\.(save_as_mainfile|save_mainfile|read_homefile|read_factory_settings|open_mainfile|quit_blender|url_open)\b/, why: 'it saves, opens, resets or closes Blender itself — the tool saves the model for you after your script runs' },
  { re: /\bbpy\.ops\.(preferences|script)\.|\baddon_(install|enable|remove)\b|\bbpy\.utils\.execfile\b/, why: 'it changes Blender\'s own setup or runs another script' },
  { re: /\blibraries\.write\b|\bexpanduser\b|\bPath\.home\b|\bos\.environ\b|\bgetenv\b|\bfrom\s+os\s+import\s+[^\n;]*\benviron\b/, why: 'it builds a path outside the model folder' },
];
// These are ABOUT what is inside the quotes, so they read the script as written.
const TEXT_RULES: Array<{ re: RegExp; why: string }> = [
  { re: /["'](?:[A-Za-z]:[\\/]|\\\\|~[\\/]|\/(?:Users|home|etc|tmp|var|Applications|mnt|opt)\b)/, why: 'it contains an absolute path — build every path from ASSET_DIR, e.g. os.path.join(ASSET_DIR, "icon.png")' },
  { re: /\.\.[\\/]/, why: 'it climbs out of the model folder with ".." — build every path from ASSET_DIR' },
];

export function checkBlenderScript(script: string): string | null {
  const code = codeOnly(script);
  for (const [rules, text] of [[CODE_RULES, code], [TEXT_RULES, script]] as const) {
    for (const rule of rules) {
      const m = rule.re.exec(text);
      if (m) return `The script was not run: ${rule.why} (found "${m[0].trim()}"). Scripts here only build the model and write inside its own folder.`;
    }
  }
  return null;
}
