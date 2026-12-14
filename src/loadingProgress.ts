import { proxy } from 'valtio'
import { LoadingProgressModel, LoadingStageDef } from './loadingProgressModel'

// Shown by the loading screen (AppStatus): one bar over everything joining the server takes. Stages that do not happen (no server resource pack)
// are passed over when a later stage begins.
const SERVER_STAGES: Array<LoadingStageDef & { when?: keyof ServerLoadingOptions }> = [
  { id: 'data', label: 'Wczytywanie danych gry', weight: 12, expectedMs: 1200 },
  { id: 'proxy', label: 'Wybieranie proxy', weight: 6, expectedMs: 1200, when: 'autoProxy' },
  { id: 'version', label: 'Sprawdzanie serwera', weight: 16, expectedMs: 1500, when: 'autoVersion' },
  { id: 'textures', label: 'Przygotowywanie tekstur', weight: 10, expectedMs: 900 },
  { id: 'auth', label: 'Logowanie', weight: 10, expectedMs: 2500, when: 'microsoftAuth' },
  { id: 'connect', label: 'Łączenie z serwerem', weight: 4, expectedMs: 300 },
  { id: 'login', label: 'Logowanie na serwer', weight: 3, expectedMs: 300 },
  { id: 'config', label: 'Odbieranie danych serwera', weight: 3, expectedMs: 400 },
  { id: 'join', label: 'Wchodzenie do świata', weight: 3, expectedMs: 400 },
  { id: 'resourcePack', label: 'Pobieranie paczki zasobów serwera', weight: 12, expectedMs: 4000 },
  { id: 'viewer', label: 'Uruchamianie renderera', weight: 10, expectedMs: 1500 },
  { id: 'chunks', label: 'Wczytywanie chunków', weight: 30, expectedMs: 8000, when: 'waitForChunks' }
]

export interface ServerLoadingOptions {
  /** a proxy is picked by pinging the known ones */
  autoProxy: boolean
  /** the server is pinged for its version first */
  autoVersion: boolean
  microsoftAuth: boolean
  waitForChunks: boolean
}

export const loadingProgressState = proxy({
  active: false,
  /** 0..1 */
  value: 0,
  label: '',
  detail: ''
})

/** when each stage began (ms since the load started), to calibrate the stage durations on a real device: `loadingProgressTimeline` in the console */
export const loadingProgressTimeline: Array<{ stage: string, at: number }> = []
globalThis.loadingProgressTimeline = loadingProgressTimeline

let model: LoadingProgressModel | undefined
let ticker: ReturnType<typeof setInterval> | undefined
let startedAt = 0

const refresh = () => {
  if (!model) return
  loadingProgressState.value = model.value()
  loadingProgressState.label = model.currentStage?.label ?? ''
  loadingProgressState.detail = model.detail
}

export const beginLoadingStage = (id: string) => {
  if (!model) return
  const before = model.currentStage?.id
  model.begin(id)
  if (model.currentStage?.id !== before) loadingProgressTimeline.push({ stage: id, at: Math.round(performance.now() - startedAt) })
  refresh()
}

export const reportLoadingStage = (id: string, fraction: number, detail?: string) => {
  model?.report(id, fraction, detail)
  refresh()
}

export const endLoadingProgress = () => {
  if (!model) return
  model.finishAll()
  refresh()
  model = undefined
  clearInterval(ticker)
  ticker = undefined
  loadingProgressState.active = false
}

const formatMb = (bytes: number) => `${(bytes / 1_048_576).toFixed(1)} MB`

const start = (stages: LoadingStageDef[], firstStage: string) => {
  endLoadingProgress()
  loadingProgressTimeline.length = 0
  startedAt = performance.now()
  model = new LoadingProgressModel(stages)
  loadingProgressState.active = true
  beginLoadingStage(firstStage)
  // the estimate of a running stage moves with time even when nothing reports
  ticker = setInterval(refresh, 100)
}

export const startServerLoadingProgress = (options: ServerLoadingOptions) => {
  start(SERVER_STAGES.filter(stage => !stage.when || options[stage.when]), 'data')
}

/** protocol state of the connection (minecraft-protocol `state` event) */
export const onConnectionStateChanged = (state: string) => {
  switch (state) {
    case 'login': {
      beginLoadingStage('login')
      break
    }
    case 'configuration': {
      beginLoadingStage('config')
      break
    }
    case 'play': {
      beginLoadingStage('join')
      break
    }
  }
}

export const reportResourcePackDownload = (loaded: number, total: number) => {
  beginLoadingStage('resourcePack')
  if (total > 0) reportLoadingStage('resourcePack', loaded / total, `${formatMb(loaded)} / ${formatMb(total)}`)
}
