/* eslint-disable no-await-in-loop */
// Server resource packs in the renderer. src/nightland/resourcePacks decides which packs are in use (prompt, download, SHA-1,
// cache, statuses for the server); here the stack it settles on is mounted and the textures, models and GUI pictures are rebuilt
// from it. Each pack zip is mounted read-only (ZenFS) at its own /resourcepack/… path, nothing is extracted; a later pack is a
// higher layer and wins where two packs have the same file, like in the vanilla client.
import { join, dirname, basename } from 'path'
import fs from 'fs'
import { proxy } from 'valtio'
import { armorTextures } from 'minecraft-renderer/src/three/entity/armorModels'
import { allTexturePaths } from 'minecraft-inventory/src/bundledTexturesConfig'
import { mountServerResourcePack, unmountServerResourcePack } from './browserfs'
import { appReplacableResources, resourcesContentOriginal } from './generated/resources'
import { gameAdditionalState } from './globalState'
import { createConsoleLogProgressReporter, ProgressReporter } from './core/progressReporter'
import { inventoryBundledConfig } from './react/inventory/inventoryTexturesConfig'
import type { ApplyResult, PackToApply } from './nightland/resourcePacks/manager'

export const resourcePackState = proxy({
  /** a server pack is being downloaded or applied: the world waits for it before it is shown */
  isServerInstalling: false,
  /** number of server packs in use */
  serverPacks: 0,
  /** bumped after every rebuild, for the sound system */
  appliedVersion: 0,
})

const getLoadedImage = async (url: string) => {
  const img = new Image()
  img.src = url
  await new Promise((resolve, reject) => {
    img.onload = resolve
    img.onerror = reject
  })
  return img
}

const existsAsync = async (path: string) => {
  try {
    await fs.promises.stat(path)
    return true
  } catch (err) {
    return false
  }
}

const getSizeFromImage = async (filePath: string) => {
  const probeImg = new Image()
  const file = await fs.promises.readFile(filePath, 'base64')
  probeImg.src = `data:image/png;base64,${file}`
  await new Promise((resolve, reject) => {
    probeImg.addEventListener('load', resolve)
    probeImg.addEventListener('error', reject)
  })
  if (probeImg.width !== probeImg.height) throw new Error(`Probe texture ${filePath} is not square`)
  return probeImg.width
}

// #region the stack of mounted server packs

/** mount paths of the server packs in use, lowest priority first */
let serverPackLayers: string[] = []
let mountGeneration = 0

/** the base paths of the packs in use, lowest priority first */
export const getActiveResourcepackBasePaths = () => [...serverPackLayers]

/** the top pack, or the top one with its own sounds.json (the sound system reads one pack) */
export const getActiveResourcepackBasePath = async () => {
  for (const path of [...serverPackLayers].reverse()) {
    if (await existsAsync(`${path}/assets/minecraft/sounds.json`)) return path
  }
  return serverPackLayers.at(-1) ?? null
}

/**
 * Makes `packs` (lowest priority first) the server packs in use and rebuilds the textures with them. A pack that is not a
 * resource pack (not a zip, no pack.mcmeta) is left out and reported in `failed`; an error of the rebuild itself is thrown.
 */
export const applyServerResourcePacks = async (packs: PackToApply[], progressReporter = createConsoleLogProgressReporter('resource packs')): Promise<ApplyResult> => {
  for (const path of serverPackLayers) unmountServerResourcePack(path)
  serverPackLayers = []
  mountGeneration++
  const failed: ApplyResult['failed'] = []
  for (const [index, pack] of packs.entries()) {
    const path = `/resourcepack/${mountGeneration}-${index}`
    try {
      await mountServerResourcePack(path, pack.data)
      if (!(await existsAsync(`${path}/pack.mcmeta`))) throw new Error('To nie jest paczka zasobów: brak pliku pack.mcmeta.')
      serverPackLayers.push(path)
    } catch (error) {
      unmountServerResourcePack(path)
      console.warn(`[resource packs] ${pack.url} cannot be used`, error)
      failed.push({ uuid: pack.uuid, error })
    }
  }
  gameAdditionalState.usingServerResourcePack = serverPackLayers.length > 0
  resourcePackState.serverPacks = serverPackLayers.length
  await updateTextures(progressReporter)
  if (currentErrors.length > 0) {
    console.warn(`[resource packs] applied with ${currentErrors.length} unreadable files:`, currentErrors)
  }
  resourcePackState.appliedVersion++
  return { failed }
}

/** unreadable files of the last rebuild, see the console */
export const getResourcePackErrors = () => [...currentErrors]

// #endregion

let currentErrors = [] as string[]

const getResourcepackTilesFromPack = async (basePath: string, type: 'blocks' | 'items' | 'armor', existingTextures: string[]) => {
  let firstTextureSize: number | undefined
  const namespaces = await fs.promises.readdir(join(basePath, 'assets')).catch(() => [] as string[])

  const textures = {} as Record<string, HTMLImageElement>
  let path
  switch (type) {
    case 'blocks':
      path = 'block'
      break
    case 'items':
      path = 'item'
      break
    case 'armor':
      path = 'models/armor'
      break
    default:
      throw new Error('Invalid type')
  }
  for (const namespace of namespaces) {
    const texturesCommonBasePath = `${basePath}/assets/${namespace}/textures`
    const isMinecraftNamespace = namespace === 'minecraft'
    let texturesBasePath = `${texturesCommonBasePath}/${path}`
    const texturesBasePathAlt = `${texturesCommonBasePath}/${path}s`
    if (!(await existsAsync(texturesBasePath))) {
      if (await existsAsync(texturesBasePathAlt)) {
        texturesBasePath = texturesBasePathAlt
      }
    }
    const allInterestedPaths = new Set(
      existingTextures
        .filter(tex => (isMinecraftNamespace && !tex.includes(':')) || (tex.includes(':') && tex.split(':')[0] === namespace))
        .map(tex => {
          tex = tex.split(':')[1] ?? tex
          if (tex.includes('/')) {
            return join(`${texturesCommonBasePath}/${tex}`)
          }
          return join(texturesBasePath, tex)
        })
    )
    const allInterestedPathsPerDir = new Map<string, string[]>()
    for (const path of allInterestedPaths) {
      const dir = dirname(path)
      if (!allInterestedPathsPerDir.has(dir)) {
        allInterestedPathsPerDir.set(dir, [])
      }
      const file = basename(path)
      allInterestedPathsPerDir.get(dir)!.push(file)
    }

    const allInterestedImages = [] as string[]
    for (const [dir, paths] of allInterestedPathsPerDir) {
      if (!await existsAsync(dir)) {
        continue
      }
      const dirImages = (await fs.promises.readdir(dir)).filter(f => f.endsWith('.png')).map(f => f.replace('.png', ''))
      allInterestedImages.push(...dirImages.filter(image => paths.includes(image)).map(image => `${dir}/${image}`))
    }

    if (allInterestedImages.length === 0) {
      continue
    }

    const firstImageFile = allInterestedImages[0]!
    try {
      firstTextureSize ??= await getSizeFromImage(`${firstImageFile}.png`)
    } catch (err) { }
    // eslint-disable-next-line @typescript-eslint/no-loop-func
    const newTextures = Object.fromEntries(await Promise.all(allInterestedImages.map(async (image) => {
      const imageRelative = image.replace(`${texturesBasePath}/`, '').replace(`${texturesCommonBasePath}/`, '')
      const textureName = isMinecraftNamespace ? imageRelative : `${namespace}:${imageRelative}`
      try {
        const contents = await fs.promises.readFile(`${image}.png`, 'base64')
        const img = await getLoadedImage(`data:image/png;base64,${contents}`)
        return [textureName, img]
      } catch (err) {
        currentErrors.push(`[${imageRelative}] ${err.message}`)
        return [textureName, undefined]
      }
    })))
    Object.assign(textures, Object.fromEntries(Object.entries(newTextures).filter(([, img]) => img !== undefined)))
  }
  return {
    firstTextureSize,
    textures,
  }
}

/** textures of every pack in use, a higher pack replacing the same texture of a lower one */
export const getResourcepackTiles = async (type: 'blocks' | 'items' | 'armor', existingTextures: string[], progressReporter?: ProgressReporter) => {
  const basePaths = getActiveResourcepackBasePaths()
  if (basePaths.length === 0) return
  let tileSize: number | undefined
  const textures = {} as Record<string, HTMLImageElement>
  for (const basePath of basePaths) {
    const layer = await getResourcepackTilesFromPack(basePath, type, existingTextures)
    Object.assign(textures, layer.textures)
    // one atlas for all packs: the largest tile, smaller textures are scaled up
    if (layer.firstTextureSize) tileSize = Math.max(tileSize ?? 0, layer.firstTextureSize)
  }
  return { firstTextureSize: tileSize, textures }
}

const prepareBlockstatesAndModels = async (progressReporter: ProgressReporter) => {
  const resources = appViewer.resourcesManager.currentResources!
  resources.customBlockStates = {}
  resources.customModels = {}
  resources.customItemModelNames = {}
  const usedBlockTextures = new Set<string>()
  const usedItemTextures = new Set<string>()
  const basePaths = getActiveResourcepackBasePaths()
  if (basePaths.length === 0) return
  progressReporter.beginStage('read-resource-pack-blockstates-and-models', 'Reading resource pack blockstates and models')

  const readModelData = async (path: string, type: 'models' | 'blockstates', namespaceDir: string) => {
    if (!(await existsAsync(path))) return
    const files = await fs.promises.readdir(path)
    const jsons = {} as Record<string, any>
    await Promise.all(files.map(async (file) => {
      const filePath = `${path}/${file}`
      if (file.endsWith('.json')) {
        const contents = await fs.promises.readFile(filePath, 'utf8')
        let name = file.replace('.json', '')
        const isBlock = path.endsWith('block')
        if (type === 'models') {
          name = `${isBlock ? 'block' : 'item'}/${name}`
        }
        const parsed = JSON.parse(contents)
        if (namespaceDir === 'minecraft') {
          jsons[name] = parsed
        }
        jsons[`${namespaceDir}:${name}`] = parsed
        if (type === 'models') {
          for (let texturePath of Object.values(parsed.textures ?? {})) {
            if (typeof texturePath !== 'string') continue
            if (texturePath.startsWith('#')) continue
            if (!texturePath.includes(':')) texturePath = `minecraft:${texturePath}`
            if (isBlock) {
              usedBlockTextures.add(texturePath as string)
            } else {
              usedItemTextures.add(texturePath as string)
            }
          }
        }
      }
    }))
    return jsons
  }

  const readCustomModelData = async (path: string, namespaceDir: string) => {
    if (!(await existsAsync(path))) return
    const files = await fs.promises.readdir(path)
    const customModelData = {} as Record<string, string[]>
    await Promise.all(files.map(async (file) => {
      const filePath = `${path}/${file}`
      if (file.endsWith('.json')) {
        const contents = await fs.promises.readFile(filePath, 'utf8')
        const name = file.replace('.json', '')
        const parsed = JSON.parse(contents)
        const entries: string[] = []
        if (path.endsWith('/items')) { // 1.21.4+
          // TODO: Support other properties too
          if (parsed.model?.type === 'range_dispatch' && parsed.model?.property === 'custom_model_data') {
            for (const entry of parsed.model?.entries ?? []) {
              const threshold = entry.threshold ?? 0
              let modelPath = entry.model?.model
              if (typeof modelPath !== 'string') continue
              if (!modelPath.includes(':')) modelPath = `minecraft:${modelPath}`
              entries[threshold] = modelPath
            }
          }
        } else if (path.endsWith('/models/item')) { // pre 1.21.4
          for (const entry of parsed.overrides ?? []) {
            if (entry.predicate?.custom_model_data && entry.model) {
              let modelPath = entry.model
              if (typeof modelPath !== 'string') continue
              if (!modelPath.includes(':')) modelPath = `minecraft:${modelPath}`
              entries[entry.predicate.custom_model_data] = modelPath
            }
          }
        }
        if (entries.length > 0) {
          customModelData[`${namespaceDir}:${name}`] = entries
        }
      }
    }))
    return customModelData
  }

  const readData = async (basePath: string, namespaceDir: string) => {
    const blockstatesPath = `${basePath}/assets/${namespaceDir}/blockstates`
    const blockModelsPath = `${basePath}/assets/${namespaceDir}/models/block`
    const itemsPath = `${basePath}/assets/${namespaceDir}/items`
    const itemModelsPath = `${basePath}/assets/${namespaceDir}/models/item`

    Object.assign(resources.customBlockStates!, await readModelData(blockstatesPath, 'blockstates', namespaceDir))
    Object.assign(resources.customModels!, await readModelData(blockModelsPath, 'models', namespaceDir))
    Object.assign(resources.customModels!, await readModelData(itemModelsPath, 'models', namespaceDir))

    for (const [key, value] of Object.entries(await readCustomModelData(itemsPath, namespaceDir) ?? {})) {
      resources.customItemModelNames[key] = value
    }
    for (const [key, value] of Object.entries(await readCustomModelData(itemModelsPath, namespaceDir) ?? {})) {
      resources.customItemModelNames[key] = value
    }
  }

  // lowest pack first: a higher pack's blockstate or model replaces the lower one's
  for (const basePath of basePaths) {
    try {
      const assetsDirs = await fs.promises.readdir(join(basePath, 'assets'))
      for (const assetsDir of assetsDirs) {
        await readData(basePath, assetsDir)
      }
    } catch (err) {
      console.error(`Failed to read some of resource pack blockstates and models (${basePath})`, err)
      currentErrors.push(`Failed to read blockstates/models of ${basePath}: ${err.message}`)
    }
  }
  return {
    usedBlockTextures,
    usedItemTextures
  }
}

/** the file at `relativePath` in the highest pack that has it */
const findInPacks = async (relativePath: string) => {
  for (const basePath of [...getActiveResourcepackBasePaths()].reverse()) {
    const path = `${basePath}/assets/${relativePath}`
    if (await existsAsync(path)) return path
  }
  return null
}

const updateAllReplacableTextures = async () => {
  const setCustomCss = async (path: string | null, varName: string, repeat = 1) => {
    if (path) {
      const contents = await fs.promises.readFile(path, 'base64')
      const dataUrl = `data:image/png;base64,${contents}`
      document.body.style.setProperty(varName, repeatArr(`url(${dataUrl})`, repeat).join(', '))
    } else {
      document.body.style.setProperty(varName, '')
    }
    // the pack's own button and slider textures replace the flat NightLand ones (button.module.css, slider.module.css)
    if (varName === '--widgets-gui-atlas') document.body.classList.toggle('nl-pack-widgets', !!path)
  }
  const setCustomPicture = async (key: string, path: string | null) => {
    let contents = resourcesContentOriginal[key]
    if (path) {
      const file = await fs.promises.readFile(path, 'base64')
      contents = `data:image/png;base64,${file}`
    }
    appReplacableResources[key].content = contents
  }
  const vars = Object.entries(appReplacableResources).filter(([, x]) => x.cssVar)
  for (const [key, { cssVar, cssVarRepeat, resourcePackPath }] of vars) {
    const path = await findInPacks(resourcePackPath)
    if (cssVar) {
      await setCustomCss(path, cssVar, cssVarRepeat ?? 1)
    }
    await setCustomPicture(key, path)
  }

  // resource pack overrides of the inventory GUI textures
  inventoryBundledConfig.clearOverrides()
  for (const texPath of allTexturePaths) {
    const path = await findInPacks(`minecraft/textures/${texPath}`)
    if (path) {
      const file = await fs.promises.readFile(path, 'base64')
      inventoryBundledConfig.setOverride(texPath, `data:image/png;base64,${file}`)
    }
  }
  inventoryBundledConfig.resetRenderedSlots()
}

const repeatArr = (arr, i) => Array.from({ length: i }, () => arr)

const updateTextures = async (progressReporter: ProgressReporter = createConsoleLogProgressReporter(), skipResourcesLoad = false) => {
  if (!appViewer.resourcesManager.currentResources) {
    appViewer.resourcesManager.resetResources()
  }
  const resources = appViewer.resourcesManager.currentResources!
  currentErrors = []
  const origBlocksFiles = Object.keys(appViewer.resourcesManager.sourceBlocksAtlases.latest.textures)
  const origItemsFiles = Object.keys(appViewer.resourcesManager.sourceItemsAtlases.latest.textures)
  const origArmorFiles = Object.keys(armorTextures)
  const { usedBlockTextures, usedItemTextures } = await prepareBlockstatesAndModels(progressReporter) ?? {}
  progressReporter.beginStage(`generate-atlas-texture-blocks`, `Generating atlas textures`)
  const [
    blocksData,
    itemsData,
    armorData
  ] = await Promise.all([
    getResourcepackTiles('blocks', [...origBlocksFiles, ...usedBlockTextures ?? []], progressReporter),
    getResourcepackTiles('items', [...origItemsFiles, ...usedItemTextures ?? []], progressReporter),
    getResourcepackTiles('armor', origArmorFiles, progressReporter),
    updateAllReplacableTextures()
  ])
  resources.customTextures = {}

  if (blocksData) {
    resources.customTextures.blocks = {
      tileSize: blocksData.firstTextureSize,
      textures: blocksData.textures
    }
  }
  if (itemsData) {
    resources.customTextures.items = {
      tileSize: itemsData.firstTextureSize,
      textures: itemsData.textures
    }
  }
  if (armorData) {
    resources.customTextures.armor = {
      tileSize: armorData.firstTextureSize,
      textures: armorData.textures
    }
  }
  progressReporter.endStage('generate-atlas-texture-blocks')

  if (!skipResourcesLoad) {
    await appViewer.resourcesManager.updateAssetsData({ })
  }
}

/** rebuilds the textures from the packs in use (none: the base textures); `skipResourcesLoad` leaves the atlas rebuild to the caller */
export const resourcepackReload = async (skipResourcesLoad = false) => {
  await updateTextures(undefined, skipResourcesLoad)
}
