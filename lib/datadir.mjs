// Where the npm package keeps its database: a fixed directory per person, so watches and
// seat maps survive however the client starts npx. MOVIES_DATA overrides it.
import os from "node:os"
import path from "node:path"

export function dataDir(env = process.env, platform = process.platform, home = os.homedir()) {
  if (env.MOVIES_DATA) return env.MOVIES_DATA
  if (platform === "win32") return path.join(env.LOCALAPPDATA || path.join(home, "AppData", "Local"), "zyx-tw-movies")
  if (platform === "darwin") return path.join(home, "Library", "Application Support", "zyx-tw-movies")
  return path.join(env.XDG_DATA_HOME || path.join(home, ".local", "share"), "zyx-tw-movies")
}
