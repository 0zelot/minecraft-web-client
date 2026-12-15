/// <reference types="./src/env" />
import { defineConfig, mergeRsbuildConfig, RsbuildPluginAPI } from '@rsbuild/core'
import { pluginReact } from '@rsbuild/plugin-react'
import { pluginTypedCSSModules } from '@rsbuild/plugin-typed-css-modules'
import { pluginNodePolyfill } from '@rsbuild/plugin-node-polyfill'
import { pluginTypeCheck } from '@rsbuild/plugin-type-check'
import path from 'path'
import childProcess from 'child_process'
import fs from 'fs'
import fsExtra from 'fs-extra'
import { promisify } from 'util'
import { generateSW } from 'workbox-build'
import { getSwAdditionalEntries } from './scripts/build'
import { appAndRendererSharedConfig } from './rsbuildSharedConfig'
import { genLargeDataAliases } from './scripts/genLargeDataAliases'
// @ts-ignore
import { compressSingleFile } from './scripts/compressSingleFile.mjs'
import { pngDataUrlsToWebp } from './scripts/webpImages.mjs'
// @ts-ignore
import sharp from 'sharp'
import supportedVersions from './src/supportedVersions.mjs'
import { startWsServer } from './scripts/wsServer'
import { applyWatermarkPackagesToConfig } from './scripts/watermarkLockfilePins'
import { copyMesherArtifacts } from './scripts/copyMesherWorkers'
// @ts-ignore
import { copyEntityTextures, replaceInFile } from './scripts/nightland/textures/replacements.cjs'
// @ts-ignore
import { applyEnvToConfig } from './scripts/nightland/writeConfig.mjs'

const SINGLE_FILE_BUILD = process.env.SINGLE_FILE_BUILD === 'true'
/** smaller single file build (`pnpm build-single-file-slim`): clipped Minecraft versions, no polyfills */
const SLIM_BUILD = process.env.SLIM_BUILD === 'true'
const SINGLE_DIR = SLIM_BUILD ? 'single-slim' : 'single'

if (SINGLE_FILE_BUILD) {
    // the upstream single file build (one HTML for offline singleplayer) does not work for NightLand: the game font and the mob
    // textures are separate files, there is no singleplayer, and the proxy (WS_PROXY_URL) is served next to the page
    throw new Error('The single file build (SINGLE_FILE_BUILD) is not supported by the NightLand client. Use pnpm build (docs/assets.md).')
}

if (SINGLE_FILE_BUILD) {
    const patchCssFile = 'node_modules/pixelarticons/fonts/pixelart-icons-font.css'
    const text = fs.readFileSync(patchCssFile, 'utf8')
    fs.writeFileSync(patchCssFile, text.replaceAll("url('pixelart-icons-font.ttf?t=1711815892278') format('truetype'),", ""), 'utf8')
}

//@ts-ignore
try { require('./localSettings.js') } catch { }

const execAsync = promisify(childProcess.exec)

const buildingVersion = new Date().toISOString().split(':')[0]

const buildTime = new Date()
const buildDisplayDate = `${String(buildTime.getDate()).padStart(2, '0')}.${String(buildTime.getMonth() + 1).padStart(2, '0')}.${String(buildTime.getFullYear()).slice(-2)}`

const minecraftRendererVersion = require('minecraft-renderer/package.json').version as string

const dev = process.env.NODE_ENV === 'development'
const disableServiceWorker = process.env.DISABLE_SERVICE_WORKER === 'true'

let releaseTag
let releaseLink
let releaseChangelog
let githubRepositoryFallback

if (fs.existsSync('./assets/release.json')) {
    const releaseJson = JSON.parse(fs.readFileSync('./assets/release.json', 'utf8'))
    releaseTag = releaseJson.latestTag
    releaseLink = releaseJson.isCommit ? `/commit/${releaseJson.latestTag}` : `/releases/${releaseJson.latestTag}`
    releaseChangelog = releaseJson.changelog?.replace(/<!-- bump-type:[\w]+ -->/, '')
    githubRepositoryFallback = releaseJson.repository
}

const configJson = JSON.parse(fs.readFileSync('./config.json', 'utf8'))

// Precedence (last write wins): base config.json → LOCAL_CONFIG_FILE → CONFIG_JSON (CI / PR)
try {
    const localConfigFile = process.env.LOCAL_CONFIG_FILE || './config.local.json'
    if (fs.existsSync(localConfigFile)) {
        const localConfig = JSON.parse(fs.readFileSync(localConfigFile, 'utf8'))
        Object.assign(configJson, localConfig)
    }
} catch (err) {
    console.warn('Failed to parse LOCAL_CONFIG_FILE:', err)
}

if (process.env.CONFIG_JSON) {
    try {
        const prConfig = JSON.parse(process.env.CONFIG_JSON)
        Object.assign(configJson, prConfig)
        console.log('Applied config from CONFIG_JSON env var:', Object.keys(prConfig).join(', '))
    } catch (err) {
        console.warn('Failed to parse CONFIG_JSON env var:', err)
    }
}

applyWatermarkPackagesToConfig(configJson as Record<string, unknown>, path.resolve('pnpm-lock.yaml'))

// NightLand: server target from MC_VERSION / MC_SERVER_HOST / MC_SERVER_PORT / WS_PROXY_URL / AUTH_MODE (see .env.example).
// The nginx container rewrites dist/config.json the same way on start, so these are only build-time defaults.
Object.assign(configJson, applyEnvToConfig(configJson, process.env))

const configSource = (SINGLE_FILE_BUILD ? 'BUNDLED' : (process.env.CONFIG_JSON_SOURCE || 'REMOTE')) as 'BUNDLED' | 'REMOTE'

const faviconPath = 'favicon.png'

const enableMetrics = process.env.ENABLE_METRICS === 'true'

// base options are in ./rsbuildSharedConfig.ts
const appConfig = defineConfig({
    html: {
        template: './index.html',
        inject: 'body',
        tags: [
            ...SINGLE_FILE_BUILD ? [] : [
                {
                    tag: 'link',
                    attrs: {
                        rel: 'manifest',
                        crossorigin: 'anonymous',
                        href: 'manifest.json'
                    },
                }
            ],
            // <link rel="favicon" href="favicon.png">
            // <link rel="icon" type="image/png" href="favicon.png" />
            // <meta property="og:image" content="favicon.png" />
            {
                tag: 'link',
                attrs: {
                    rel: 'favicon',
                    href: faviconPath
                }
            },
            ...SINGLE_FILE_BUILD ? [] : [
                {
                    tag: 'link',
                    attrs: {
                        rel: 'icon',
                        type: 'image/png',
                        href: faviconPath
                    }
                },
                {
                    tag: 'meta',
                    attrs: {
                        property: 'og:image',
                        content: faviconPath
                    }
                }
            ]
        ]
    },
    output: {
        externals: [
            'sharp'
        ],
        sourceMap: {
            // production maps carry no source text: stack traces still map to files and lines, but the maps do not
            // repeat every bundled module (some dependencies carry images of the game that tree shaking drops)
            js: dev ? 'source-map' : 'nosources-source-map',
            css: dev,
        },
        minify: {
            // js: false,
            jsOptions: {
                minimizerOptions: {
                    mangle: {
                        safari10: true,
                        keep_classnames: true,
                        keep_fnames: true,
                        keep_private_props: true,
                    },
                    compress: {
                        unused: true,
                    },
                },
            },
        },
        distPath: SINGLE_FILE_BUILD ? {
            html: `./${SINGLE_DIR}`,
        } : undefined,
        inlineScripts: SINGLE_FILE_BUILD,
        inlineStyles: SINGLE_FILE_BUILD,
        // 50kb limit for data uri
        dataUriLimit: SINGLE_FILE_BUILD ? 1 * 1024 * 1024 * 1024 : 50 * 1024
    },
    performance: {
        // prefetch: {
        //     include(filename) {
        //         return filename.includes('mc-data') || filename.includes('mc-assets')
        //     },
        // },
    },
    source: {
        entry: {
            index: './src/index.ts',
        },
        // exclude: [
        //     /.woff$/
        // ],
        define: {
            'process.env.BUILD_VERSION': JSON.stringify(!dev ? buildingVersion : 'undefined'),
            'process.env.BUILD_DISPLAY_DATE': JSON.stringify(buildDisplayDate),
            // exact build time (ms) for "built 3h ago" in the main menu, production builds only like BUILD_VERSION
            'process.env.BUILD_TIME': JSON.stringify(!dev ? String(buildTime.getTime()) : ''),
            'process.env.MAIN_MENU_LINKS': JSON.stringify(process.env.MAIN_MENU_LINKS),
            'process.env.SINGLE_FILE_BUILD': JSON.stringify(process.env.SINGLE_FILE_BUILD),
            'process.env.SLIM_BUILD': JSON.stringify(process.env.SLIM_BUILD),
            'process.env.MIN_MC_VERSION': JSON.stringify(process.env.MIN_MC_VERSION ?? ''),
            'process.env.MAX_MC_VERSION': JSON.stringify(process.env.MAX_MC_VERSION ?? ''),
            'process.env.SINGLE_FILE_BUILD_MODE': JSON.stringify(process.env.SINGLE_FILE_BUILD),
            'process.platform': '"browser"',
            'process.env.GITHUB_URL':
                JSON.stringify(`https://github.com/${process.env.GITHUB_REPOSITORY || `${process.env.VERCEL_GIT_REPO_OWNER}/${process.env.VERCEL_GIT_REPO_SLUG}` || githubRepositoryFallback}`),
            'process.env.ALWAYS_MINIMAL_SERVER_UI': JSON.stringify(process.env.ALWAYS_MINIMAL_SERVER_UI),
            'process.env.RELEASE_TAG': JSON.stringify(releaseTag),
            'process.env.RELEASE_LINK': JSON.stringify(releaseLink),
            'process.env.RELEASE_CHANGELOG': JSON.stringify(releaseChangelog),
            'process.env.DISABLE_SERVICE_WORKER': JSON.stringify(disableServiceWorker),
            'process.env.INLINED_APP_CONFIG': JSON.stringify(configSource === 'BUNDLED' ? configJson : null),
            'process.env.ENABLE_COOKIE_STORAGE': JSON.stringify(process.env.ENABLE_COOKIE_STORAGE || true),
            'process.env.COOKIE_STORAGE_PREFIX': JSON.stringify(process.env.COOKIE_STORAGE_PREFIX || ''),
            'process.env.WS_PORT': JSON.stringify(enableMetrics ? 8081 : false),
            'process.env.MINECRAFT_RENDERER_VERSION': JSON.stringify(minecraftRendererVersion),
            'process.env.BOAT_PHYS_DEBUG': JSON.stringify(process.env.BOAT_PHYS_DEBUG),
        },
    },
    server: {
        // strictPort: true,
        // publicDir: {
        //     name: 'assets',
        // },
        // `pnpm start` runs proxy/ on 8080 next to the dev server: /ws and /rp go to it like nginx does in production
        proxy: {
            '/ws': { target: 'http://127.0.0.1:8080', ws: true, headers: { 'X-Real-IP': '127.0.0.1' } },
            '/rp': { target: 'http://127.0.0.1:8080', headers: { 'X-Real-IP': '127.0.0.1' } },
        },
    },
    plugins: [
        pluginTypedCSSModules(),
        {
            name: 'test',
            setup(build: RsbuildPluginAPI) {
                const prep = async () => {
                    console.time('total-prep')
                    fs.mkdirSync('./generated', { recursive: true })
                    // generated mc-data depends on the version clipping of the slim build: regenerate when switching between variants
                    const dataVariant = SLIM_BUILD ? `slim ${process.env.MIN_MC_VERSION ?? ''}-${process.env.MAX_MC_VERSION ?? ''}` : (process.env.MIN_MC_VERSION || process.env.MAX_MC_VERSION) ? `clip ${process.env.MIN_MC_VERSION ?? ''}-${process.env.MAX_MC_VERSION ?? ''}` : 'full'
                    const dataVariantFile = './generated/data-variant.txt'
                    const variantChanged = (fs.existsSync(dataVariantFile) ? fs.readFileSync(dataVariantFile, 'utf8') : 'full') !== dataVariant
                    if (variantChanged || !fs.existsSync('./generated/minecraft-data-optimized.json') || !fs.existsSync('./generated/mc-assets-compressed.js') || require('./generated/minecraft-data-optimized.json').versionKey !== require('minecraft-data/package.json').version) {
                        childProcess.execSync('tsx ./scripts/makeOptimizedMcData.mjs', { stdio: 'inherit' })
                        fs.writeFileSync(dataVariantFile, dataVariant)
                    }
                    childProcess.execSync('tsx ./scripts/genShims.ts', { stdio: 'inherit' })
                    if (!fs.existsSync('./generated/latestBlockCollisionsShapes.json') || require('./generated/latestBlockCollisionsShapes.json').versionKey !== require('minecraft-data/package.json').version) {
                        childProcess.execSync('tsx ./scripts/optimizeBlockCollisions.ts', { stdio: 'inherit' })
                    }
                    // childProcess.execSync(['tsx', './scripts/genLargeDataAliases.ts', ...(SINGLE_FILE_BUILD ? ['--compressed'] : [])].join(' '), { stdio: 'inherit' })
                    // the large data ships compressed (base64 deflate, inflated once at startup, the text is then freed): ~64 MB less memory for the whole session
                    // (the raw json stays in memory twice: script source + parsed constant), and on an iPhone 14 Pro the data was ready 2-6x sooner (3.2 vs 18.3 MB).
                    // Dev too, so phones behave the same in dev (the compressed files are generated anyway). ALWAYS_COMPRESS_LARGE_DATA=false opts out.
                    genLargeDataAliases(SINGLE_FILE_BUILD || process.env.ALWAYS_COMPRESS_LARGE_DATA !== 'false')
                    fs.mkdirSync('./dist', { recursive: true })
                    // open entity textures (assets/open) under the paths the renderer loads, never the game's own
                    copyEntityTextures('./dist/textures/entity')
                    fs.copyFileSync('./assets/favicon.png', './dist/favicon.png')
                    fs.copyFileSync('./assets/playground.html', './dist/playground.html')
                    fs.copyFileSync('./assets/manifest.json', './dist/manifest.json')
                    // linked from the footer of every screen ("Autorzy i licencje"), with the license it points to
                    fs.copyFileSync('./CREDITS.md', './dist/CREDITS.md')
                    fs.copyFileSync('./LICENSE', './dist/LICENSE.txt')
                    fs.copyFileSync('./assets/config.html', './dist/config.html')
                    fs.copyFileSync('./assets/debug-inputs.html', './dist/debug-inputs.html')
                    if (fs.existsSync('./assets/release.json')) {
                        fs.copyFileSync('./assets/release.json', './dist/release.json')
                    }

                    if (configSource === 'REMOTE') {
                        fs.writeFileSync('./dist/config.json', JSON.stringify(configJson, undefined, 2), 'utf8')
                    }
                    // childProcess.execSync('tsx ./scripts/genMcDataTypes.ts', { stdio: 'inherit' })
                    // childProcess.execSync('tsx ./scripts/genPixelartTypes.ts', { stdio: 'inherit' })
                    const rendererRoot = path.dirname(require.resolve('minecraft-renderer/package.json'))
                    const copiedMesher = await copyMesherArtifacts({
                        mesherDistDir: path.join(rendererRoot, 'dist'),
                        outDir: './dist',
                        wasmPath: path.join(rendererRoot, 'src/wasm-mesher/runtime-build/wasm_mesher_bg.wasm'),
                    })
                    // the renderer workers are copied, not bundled: their embedded game images are swapped here
                    let workerImages = 0
                    for (const file of copiedMesher) {
                        if (/\.js(\.map)?$/.test(file)) workerImages += replaceInFile(file)
                    }
                    console.log(`renderer workers: ${workerImages} game images replaced with open ones`)
                    const copiedBase = copiedMesher.map(file => path.basename(file))
                    if (!copiedBase.includes('mesher.js')) {
                        throw new Error('mesher.js not found')
                    }
                    if (!copiedBase.includes('lightOwnerWorker.js')) {
                        throw new Error('lightOwnerWorker.js not found: rebuild/install minecraft-renderer with zardoy/minecraft-renderer#96 before building this client')
                    }
                    if (!copiedBase.includes('wasm_mesher_bg.wasm')) {
                        console.warn('wasm_mesher_bg.wasm not found')
                    }
                    fs.writeFileSync('./dist/version.txt', buildingVersion, 'utf-8')

                    // Start WebSocket server in development
                    if (dev && enableMetrics) {
                        await startWsServer(8081, false)
                    }

                    console.timeEnd('total-prep')
                }
                if (!dev) {
                    build.onBeforeBuild(async () => {
                        await prep()
                    })
                    build.onAfterBuild(async () => {
                        if (fs.readdirSync('./assets/customTextures').length > 0) {
                            childProcess.execSync('tsx ./scripts/patchAssets.ts', { stdio: 'inherit' })
                        }

                        if (SINGLE_FILE_BUILD) {
                            // check that only index.html is in the dist/single folder
                            const singleBuildFiles = fs.readdirSync(`./dist/${SINGLE_DIR}`)
                            if (singleBuildFiles.length !== 1 || singleBuildFiles[0] !== 'index.html') {
                                throw new Error(`Single file build must only have index.html in the dist/${SINGLE_DIR} folder. Ensure workers are imported & built correctly.`)
                            }

                            // process index.html
                            const singleBuildHtml = `./dist/${SINGLE_DIR}/index.html`
                            let html = fs.readFileSync(singleBuildHtml, 'utf8')
                            const verToMajor = (ver: string) => ver.split('.').slice(0, 2).join('.')
                            const supportedMajorVersions = [...new Set(supportedVersions.map(a => verToMajor(a)))].join(', ')
                            html = `<!DOCTYPE html><!-- MINECRAFT WEB CLIENT ${releaseTag ?? ''} -->\n<!-- A true SINGLE FILE BUILD with built-in server -->\n<!-- All textures, assets and Minecraft data for ${supportedMajorVersions} inlined into one file. -->\n${html}`

                            const resizedImage = (await (sharp('./assets/favicon.png') as any).resize(64).toBuffer()).toString('base64')
                            html = html.replace('favicon.png', `data:image/png;base64,${resizedImage}`)
                            html += '<script id="mesher-worker-code">' + fs.readFileSync('./dist/mesher.js', 'utf8') + '</script>'
                            // slim build: the PNG atlases as lossless WebP (about -0.6 MB)
                            if (SLIM_BUILD) {
                                const webp = await pngDataUrlsToWebp(html)
                                html = webp.html
                                console.log(`slim: ${webp.count} PNG images as WebP, ${(webp.before / 1024).toFixed(0)} -> ${(webp.after / 1024).toFixed(0)} KB`)
                            }
                            // gzip the inline scripts (inflated at load time, needs DecompressionStream): the full file gets about 45% smaller, the slim one about half
                            html = compressSingleFile(html)
                            fs.writeFileSync(singleBuildHtml, html, 'utf8')
                            // write output file size
                            console.log('single file size', (fs.statSync(singleBuildHtml).size / 1024 / 1024).toFixed(2), 'mb')
                        } else {
                            if (!disableServiceWorker) {
                            const { count, size, warnings } = await generateSW({
                                    // dontCacheBustURLsMatching: [new RegExp('...')],
                                    globDirectory: 'dist',
                                    skipWaiting: true,
                                    clientsClaim: true,
                                    additionalManifestEntries: getSwAdditionalEntries(),
                                    globPatterns: [],
                                    swDest: './dist/service-worker.js',
                                })
                            }
                        }

                        // no Mojang / Microsoft assets in the build (docs/assets.md): any violation fails the build, there is no switch to skip it
                        childProcess.execSync('node scripts/nightland/auditAssets.mjs --dist dist', { stdio: 'inherit' })
                    })
                }
                build.onBeforeStartDevServer(() => prep())
            },
        },
    ],
    // performance: {
    //     bundleAnalyze: {
    //         analyzerMode: 'json',
    //         reportFilename: 'report.json',
    //     },
    // },
})

export default mergeRsbuildConfig(
    appAndRendererSharedConfig(),
    appConfig
)
