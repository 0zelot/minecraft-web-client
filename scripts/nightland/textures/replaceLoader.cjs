// rspack loader for the asset packages (mc-assets, minecraft-renderer, minecraft-inventory): every image of the game in them
// (an imported PNG, or a data: URL inside a JS / TS / JSON module) is swapped for its open replacement from assets/open
// before bundling, so the file names (content hashes) and the service worker cache follow the new content.
const path = require('path')
const { replacementFor, replaceDataUrls, OPEN_DIR } = require('./replacements.cjs')

const IMAGE = /\.(png|jpe?g|gif|webp)$/i

module.exports = function replaceGameImages (source) {
  this.addDependency(path.join(OPEN_DIR, 'replacements.json'))
  if (IMAGE.test(this.resourcePath)) {
    const file = replacementFor(source)
    if (!file) return source
    this.addDependency(file)
    return require('fs').readFileSync(file)
  }
  const { text, replaced } = replaceDataUrls(source.toString('utf8'))
  for (const file of new Set(replaced)) this.addDependency(file)
  return replaced.length ? text : source
}
module.exports.raw = true
