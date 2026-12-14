import { useMemo, useState } from 'react'
import { Dialog, parseDialog } from '../../nightland/dialogs/model'
import { DialogEffects } from '../../nightland/dialogs/engine'
import { customClickActionFields, jsonToNbt, nbtToJson } from '../../nightland/dialogs/nbtWire'
import { createDialogRegistry, describeDialogError } from '../../nightland/dialogs/registry'
import { EXAMPLE_REGISTRY, EXAMPLE_SERVER_LINKS, EXAMPLES } from '../../nightland/dialogs/examples'
import { NightlandLayer } from './NightlandLayer'
import { DialogView } from './DialogView'
import Footer from './Footer'
import ui from './ui.module.css'
import styles from './dialogPreview.module.css'

// ?dialogPreview: write a dialog in JSON (as in a data pack or a plugin) and see it the way players will, with what each button
// would send to the server. Nothing is sent anywhere. The registry has the example dialogs (nightland:regulamin,
// nightland:nagroda) for show_dialog and dialog_list, and example server links.

export const isDialogPreviewEnabled = () => new URLSearchParams(window.location.search).has('dialogPreview')

const createPreviewRegistry = () => {
  const registry = createDialogRegistry()
  registry.onRegistryData({ id: 'minecraft:dialog', entries: Object.entries(EXAMPLE_REGISTRY).map(([key, value]) => ({ key, value: jsonToNbt(value) })) })
  registry.onServerLinks({ links: EXAMPLE_SERVER_LINKS.map(link => ({ ...link, unknownType: link.unknownType ? jsonToNbt(link.unknownType) : undefined })) })
  return registry
}

const toHex = (buffer: Uint8Array) => [...buffer].map(byte => byte.toString(16).padStart(2, '0')).join(' ')

const parseJson = (source: string): { dialog?: Dialog, error?: string } => {
  let json: unknown
  try {
    json = JSON.parse(source)
  } catch (err) {
    return { error: `JSON: ${(err as Error).message}` }
  }
  try {
    return { dialog: parseDialog(jsonToNbt(json)) }
  } catch (err) {
    return { error: describeDialogError(err) }
  }
}

export default function DialogPreview () {
  const [source, setSource] = useState(() => JSON.stringify(EXAMPLES.login!.dialog, null, 2))
  const [shown, setShown] = useState<{ dialog: Dialog, key: number } | null>(null)
  const [closed, setClosed] = useState(false)
  const [log, setLog] = useState<string[]>([])
  const registry = useMemo(createPreviewRegistry, [])
  const parsed = useMemo(() => parseJson(source), [source])

  const addLog = (line: string) => setLog(current => [`${new Date().toLocaleTimeString()}  ${line}`, ...current].slice(0, 50))

  const effects: DialogEffects = useMemo(() => ({
    sendCustom (id, payload) {
      const { payload: bytes } = customClickActionFields(id, payload)
      addLog(`custom_click_action ${id} ${JSON.stringify(payload ? nbtToJson(payload) : null)} · NBT (${bytes.length} B): ${toHex(bytes).slice(0, 300)}`)
    },
    runCommand (command) {
      addLog(`polecenie: /${command}`)
    },
    suggestCommand (command) {
      addLog(`czat z wpisanym: ${command}`)
    },
    copyToClipboard (value) {
      addLog(`schowek: ${value}`)
      void navigator.clipboard?.writeText(value).catch(() => {})
    },
    resolveDialog: ref => registry.resolve(ref),
  }), [registry])

  // a dialog opened by a button (show_dialog) stays until the JSON changes
  const dialog = shown?.dialog ?? parsed.dialog
  const viewKey = `${shown?.key ?? 0}:${source}`

  const loadExample = (name: string) => {
    setSource(JSON.stringify(EXAMPLES[name]!.dialog, null, 2))
    setShown(null)
    setClosed(false)
  }

  return <NightlandLayer>
    <div className={`${ui.root} ${styles.page}`} data-testid='dialog-preview'>
      <div className={styles.layout}>
        <section className={styles.panel}>
          <h1 className={styles.heading}>Podgląd okien serwera</h1>
          <p className={styles.hint}>
            Okno w formacie JSON, takim jak w paczce danych (data/&lt;przestrzeń&gt;/dialog/*.json) lub w pluginie. W rejestrze są
            przykładowe okna <code>nightland:regulamin</code> i <code>nightland:nagroda</code> oraz przykładowe linki serwera.
          </p>
          <div className={styles.examples}>
            {Object.entries(EXAMPLES).map(([name, example]) => <button key={name} type='button' className={ui.secondary} onClick={() => loadExample(name)}>{example.label}</button>)}
          </div>
          <textarea
            className={styles.editor}
            value={source}
            spellCheck={false}
            aria-label='JSON okna'
            data-testid='dialog-preview-json'
            onChange={e => {
              setSource(e.target.value)
              setShown(null)
              setClosed(false)
            }}
          />
          {parsed.error && <p className={styles.parseError} role='alert' data-testid='dialog-preview-error'>{parsed.error}</p>}
        </section>
        <section className={styles.panel}>
          <div className={styles.stage}>
            {dialog && !closed
              ? <DialogView
                key={viewKey}
                dialog={dialog}
                effects={effects}
                lookup={registry}
                embedded
                onClose={() => {
                  addLog('okno zamknięte')
                  setClosed(true)
                }}
                onShow={next => {
                  addLog('otwarte inne okno (show_dialog)')
                  setShown({ dialog: next, key: Date.now() })
                }}
              />
              : <div className={styles.closed}>
                <p>{dialog ? 'Okno zamknięte.' : 'Popraw JSON, żeby zobaczyć okno.'}</p>
                {dialog && <button
                  type='button' className={ui.secondary} onClick={() => {
                    setShown(null)
                    setClosed(false)
                  }}>Pokaż ponownie</button>}
              </div>}
          </div>
          <h2 className={styles.heading}>Co wysłałby klient</h2>
          <ul className={styles.log} data-testid='dialog-preview-log'>
            {log.length === 0 ? <li>Kliknij przycisk okna.</li> : log.map((line, index) => <li key={index}>{line}</li>)}
          </ul>
        </section>
      </div>
      <Footer />
    </div>
  </NightlandLayer>
}
