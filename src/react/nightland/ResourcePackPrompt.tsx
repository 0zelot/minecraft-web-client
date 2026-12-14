import { proxy, ref, useSnapshot } from 'valtio'
import { hideModal, showModal } from '../../globalState'
import { parseFormattedMessagePacket } from '../../botUtils'
import type { PromptAnswer, PromptRequest } from '../../nightland/resourcePacks/manager'
import MessageFormattedString from '../MessageFormattedString'
import { useIsModalActive } from '../utilsApp'
import { NightlandLayer } from './NightlandLayer'
import Footer from './Footer'
import ui from './ui.module.css'
import styles from './overlay.module.css'

// The question the vanilla client asks before it uses a server resource pack: the server's own text (if it sent one), whether
// the pack is required, where it comes from, accept / decline. It stays until answered (Escape does not close it: the server,
// in the configuration phase, waits for the answer).

export const RESOURCE_PACK_PROMPT_MODAL = 'nl-resource-pack'

const state = proxy({
  request: null as null | PromptRequest,
})

let resolveAnswer: ((answer: PromptAnswer | undefined) => void) | null = null

const finish = (answer: PromptAnswer | undefined) => {
  const resolve = resolveAnswer
  resolveAnswer = null
  state.request = null
  hideModal({ reactType: RESOURCE_PACK_PROMPT_MODAL }, undefined, { force: true })
  resolve?.(answer)
}

const keepRequest = (request: PromptRequest) => ({ ...request, packs: request.packs.map(pack => ({ ...pack })), message: request.message === undefined ? undefined : ref(request.message as object) })

export const showResourcePackPrompt = async (request: PromptRequest) => {
  resolveAnswer?.(undefined)
  state.request = keepRequest(request)
  showModal({ reactType: RESOURCE_PACK_PROMPT_MODAL })
  return new Promise<PromptAnswer | undefined>(resolve => {
    resolveAnswer = resolve
  })
}

export const updateResourcePackPrompt = (request: PromptRequest) => {
  if (state.request) state.request = keepRequest(request)
}

export const closeResourcePackPrompt = () => finish(undefined)

const describeSources = (packs: ReadonlyArray<PromptRequest['packs'][number]>) => {
  const hosts = [...new Set(packs.map(pack => {
    try {
      return new URL(pack.url).host
    } catch {
      return pack.url
    }
  }))]
  return hosts
}

export default () => {
  const isOpen = useIsModalActive(RESOURCE_PACK_PROMPT_MODAL)
  const { request } = useSnapshot(state)
  if (!isOpen || !request) return null

  const message = request.message === undefined ? undefined : parseFormattedMessagePacket(request.message)
  const hosts = describeSources(request.packs)
  const count = request.packs.length

  return <NightlandLayer>
    <div className={styles.overlay} role='dialog' aria-modal='true' aria-labelledby='nl-pack-title' data-testid='resource-pack-prompt'>
      <div className={styles.center}>
        <section className={`${ui.card} ${styles.card}`}>
          <h1 id='nl-pack-title' className={styles.title}>Paczka zasobów serwera</h1>
          <p className={styles.text}>
            {count > 1
              ? `Serwer chce użyć ${count} paczek zasobów: własnych tekstur, modeli i dźwięków. Zostaną pobrane i nałożone na grę.`
              : 'Serwer chce użyć własnej paczki zasobów: tekstur, modeli i dźwięków. Zostanie pobrana i nałożona na grę.'}
          </p>
          {request.required && <p className={styles.required} data-testid='resource-pack-required'>
            Ten serwer wymaga paczki zasobów. Jeśli ją odrzucisz, zostaniesz rozłączony.
          </p>}
          {message && (message.formatted || message.plain) && <div className={styles.serverMessage} data-testid='resource-pack-server-message'>
            {message.formatted ? <MessageFormattedString message={message.formatted} fallbackColor='white' /> : message.plain}
          </div>}
          <ul className={styles.sources}>
            {hosts.map(host => <li key={host}>Źródło: {host}</li>)}
          </ul>
          <p className={styles.note}>Twój wybór zostanie zapamiętany. Zmienisz go w Ustawieniach (Paczki zasobów serwera).</p>
          <div className={styles.actions}>
            <button className={ui.primary} type='button' autoFocus onClick={() => finish('accept')}>Pobierz i użyj</button>
            <button className={ui.secondary} type='button' onClick={() => finish('decline')}>{request.required ? 'Odrzuć i rozłącz' : 'Nie używaj'}</button>
          </div>
        </section>
      </div>
      <Footer />
    </div>
  </NightlandLayer>
}
