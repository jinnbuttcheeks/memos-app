// Adds a release to sidestore/source.json. Used by the Release build workflow.
// node scripts/sidestore-source.mjs <version> <buildVersion> <downloadURL> <size> <minOSVersion> [notes]
import { readFileSync, writeFileSync } from "node:fs"

const [version, buildVersion, downloadURL, size, minOSVersion, notes = ""] = process.argv.slice(2)
if (!version || !buildVersion || !downloadURL || !size || !minOSVersion) {
  console.error("usage: sidestore-source.mjs <version> <buildVersion> <downloadURL> <size> <minOSVersion> [notes]")
  process.exit(1)
}
const path = new URL("../sidestore/source.json", import.meta.url)
const source = JSON.parse(readFileSync(path, "utf8"))
const app = source.apps.find((item) => item.bundleIdentifier === "com.jinjjk.memos")
if (!app) throw new Error("app missing from source.json")
app.versions = app.versions.filter((item) => item.version !== version)
app.versions.unshift({
  version,
  buildVersion,
  date: new Date().toISOString().slice(0, 10),
  localizedDescription: notes || `Memos ${version}`,
  downloadURL,
  size: Number(size),
  minOSVersion,
})
writeFileSync(path, `${JSON.stringify(source, null, 2)}\n`)
console.log(`sidestore/source.json now lists ${version} (${buildVersion})`)
