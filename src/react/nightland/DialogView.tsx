import { CSSProperties, useEffect, useMemo, useRef, useState } from 'react'
import { openURL } from 'minecraft-renderer/src/lib/simpleUtils'
import { renderBlockIcon } from 'minecraft-inventory/src/cache/blockRenderer'
import MessageFormattedString from '../MessageFormattedString'
import { resolveItemTextures } from '../inventory/sharedConnectorSetup'
import { Dialog, DialogBody, DialogButton, DialogInput, TextComponent } from '../../nightland/dialogs/model'
import { DialogEffects, DialogLookup, DialogOutcome, formatFloat, initialInputValues, InputValue, InputValues, layoutDialog, runButton, runEscape, snapToStep } from '../../nightland/dialogs/engine'
import { componentToString, normalizeComponent } from '../../nightland/dialogs/text'
import Footer from './Footer'
import ui from './ui.module.css'
import overlay from './overlay.module.css'
import styles from './dialog.module.css'

// One server dialog, NightLand style: title, body, inputs, buttons; then, depending on the button, the link question or the
// wait for the server. Used by the in-game screen (DialogScreen.tsx) and the JSON preview (DialogPreview.tsx).

/** after this long without an answer, the waiting screen offers a way back */
export const WAIT_BACK_BUTTON_DELAY_MS = 5000

type Mode =
  | { kind: 'form' }
  | { kind: 'wait' }
  | { kind: 'url', url: string, after: 'close' | 'stay' | 'wait' }

const vars = (values: Record<string, string | number>) => Object.fromEntries(Object.entries(values).map(([key, value]) => [`--${key}`, value])) as CSSProperties

export const DialogText = ({ value }: { value: TextComponent }) => {
  const message = useMemo(() => normalizeComponent(value), [value])
  return <MessageFormattedString message={message as any} formatOptions={{ doShadow: false }} />
}

// #region body

const ItemIcon = ({ id, count, showDecorations, showTooltip }: { id: string, count: number, showDecorations: boolean, showTooltip: boolean }) => {
  const name = id.replace(/^minecraft:/, '')
  const textures = useMemo(() => {
    try {
      return resolveItemTextures({ name })
    } catch {
      return {}
    }
  }, [name])
  const [blockIcon, setBlockIcon] = useState<string | null>(null)
  useEffect(() => {
    const block = textures.blockTexture
    if (!block) return
    let cancelled = false
    renderBlockIcon(block.source, block.top.slice, block.left.slice, block.right.slice).then(url => {
      if (!cancelled) setBlockIcon(url)
    }, () => {})
    return () => {
      cancelled = true
    }
  }, [textures])
  const src = textures.texture ?? blockIcon
  return <>
    {src ? <img src={src} alt={name} title={showTooltip ? id : undefined} /> : <span className={styles.itemFallback} title={showTooltip ? id : undefined}>{name}</span>}
    {showDecorations && count > 1 && <span className={styles.itemCount}>{count}</span>}
  </>
}

const BodyElement = ({ body }: { body: DialogBody }) => {
  if (body.type === 'plain_message') {
    return <p className={styles.message} style={vars({ w: body.width })}><DialogText value={body.contents} /></p>
  }
  return <div className={styles.item} data-testid='dialog-item'>
    <div className={styles.itemIcon} style={vars({ w: body.width, h: body.height })}>
      <ItemIcon id={body.item.id} count={body.item.count} showDecorations={body.showDecorations} showTooltip={body.showTooltip} />
    </div>
    {body.description && <div className={styles.itemDescription} style={vars({ w: body.description.width })}><DialogText value={body.description.contents} /></div>}
  </div>
}

// #endregion

// #region inputs

const limitLines = (value: string, maxLines?: number) => {
  if (!maxLines) return value
  const lines = value.split('\n')
  return lines.length > maxLines ? lines.slice(0, maxLines).join('\n') : value
}

const InputField = ({ input, value, onChange, autoFocus }: { input: DialogInput, value: InputValue, onChange (value: InputValue): void, autoFocus: boolean }) => {
  const id = `nl-dialog-input-${input.key}`
  switch (input.type) {
    case 'text': {
      const text = String(value)
      const label = componentToString(input.label)
      const change = (next: string) => onChange(limitLines(next.slice(0, input.maxLength), input.multiline?.maxLines))
      return <div className={styles.field} style={vars({ w: input.width })}>
        {input.labelVisible && <label className={styles.label} htmlFor={id}><DialogText value={input.label} /></label>}
        {input.multiline
          ? <textarea
            id={id}
            className={styles.textInput}
            value={text}
            maxLength={input.maxLength}
            autoFocus={autoFocus}
            aria-label={input.labelVisible ? undefined : label}
            rows={input.multiline.height ? undefined : Math.min(input.multiline.maxLines ?? 4, 8)}
            style={input.multiline.height ? { height: `calc(${input.multiline.height} * var(--u))` } : undefined}
            onChange={e => change(e.target.value)}
          />
          : <input
            id={id}
            className={styles.textInput}
            type='text'
            value={text}
            maxLength={input.maxLength}
            autoFocus={autoFocus}
            autoComplete='off'
            spellCheck={false}
            aria-label={input.labelVisible ? undefined : label}
            onChange={e => change(e.target.value)}
          />}
        {input.multiline && <span className={styles.counter}>{text.length}/{input.maxLength}</span>}
      </div>
    }
    case 'boolean':
      return <label className={styles.checkbox}>
        <input type='checkbox' checked={Boolean(value)} autoFocus={autoFocus} onChange={e => onChange(e.target.checked)} />
        <span><DialogText value={input.label} /></span>
      </label>
    case 'single_option':
      return <div className={styles.field} style={vars({ w: input.width })}>
        {input.labelVisible && <label className={styles.label} htmlFor={id}><DialogText value={input.label} /></label>}
        <select id={id} className={styles.select} value={String(value)} autoFocus={autoFocus} aria-label={input.labelVisible ? undefined : componentToString(input.label)} onChange={e => onChange(e.target.value)}>
          {input.options.map(option => <option key={option.id} value={option.id}>{option.display === undefined ? option.id : componentToString(option.display)}</option>)}
        </select>
      </div>
    case 'number_range': {
      const number = Number(value)
      const span = input.end - input.start
      // the slider runs from `start` (left) to `end` (right), also when end < start
      const steps = input.step ? Math.max(1, Math.round(Math.abs(span) / input.step)) : 1000
      const position = span === 0 ? 0 : Math.round(((number - input.start) / span) * steps)
      const toValue = (pos: number) => snapToStep(input, input.step ? input.start + Math.sign(span) * input.step * pos : input.start + (span * pos) / steps)
      const label: TextComponent = { translate: input.labelFormat, with: [normalizeComponent(input.label, true), formatFloat(number)] }
      return <div className={styles.field} style={vars({ w: input.width })}>
        <label className={styles.label} htmlFor={id}><DialogText value={label} /></label>
        <input
          id={id}
          className={styles.range}
          type='range'
          min={0}
          max={steps}
          step={1}
          value={position}
          autoFocus={autoFocus}
          aria-valuetext={formatFloat(number)}
          onChange={e => onChange(toValue(Number(e.target.value)))}
        />
      </div>
    }
  }
  return null
}

// #endregion

const ButtonView = ({ button, primary, onPress, testId, autoFocus }: { button: DialogButton, primary: boolean, onPress (): void, testId?: string, autoFocus?: boolean }) => <button
  type='button'
  autoFocus={autoFocus}
  className={`${primary ? ui.primary : ui.secondary} ${styles.button}`}
  style={vars({ w: button.width })}
  title={button.tooltip === undefined ? undefined : componentToString(button.tooltip)}
  data-testid={testId}
  onClick={onPress}
>
  <DialogText value={button.label} />
</button>

/** how wide the card should be, in GUI pixels: its widest row */
const contentWidth = (dialog: Dialog, layout: ReturnType<typeof layoutDialog>) => {
  const gap = 6
  const columns = Math.min(layout.columns, Math.max(1, layout.grid.length))
  return Math.max(
    250,
    ...dialog.body.map(body => (body.type === 'plain_message' ? body.width : body.width * 1.4 + (body.description?.width ?? 0) + gap)),
    ...dialog.inputs.map(input => ('width' in input ? input.width : 200)),
    layout.grid.length ? columns * Math.max(...layout.grid.map(button => button.width)) + (columns - 1) * gap : 0,
    layout.footer.reduce((sum, button) => sum + button.width + gap, 0),
  )
}

const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err))

export interface DialogViewProps {
  dialog: Dialog
  effects: DialogEffects
  lookup: DialogLookup
  onClose (): void
  onShow (dialog: Dialog): void
  /** only the dialog on top reacts to Escape */
  active?: boolean
  /** e.g. the preview: inside a page instead of over the game */
  embedded?: boolean
}

export const DialogView = ({ dialog, effects, lookup, onClose, onShow, active = true, embedded = false }: DialogViewProps) => {
  const layout = useMemo(() => layoutDialog(dialog, lookup), [dialog, lookup])
  const [values, setValues] = useState<InputValues>(() => initialInputValues(dialog))
  const [mode, setMode] = useState<Mode>({ kind: 'form' })
  const [error, setError] = useState<string | null>(null)
  const [canGoBack, setCanGoBack] = useState(false)

  useEffect(() => {
    if (mode.kind !== 'wait') return
    setCanGoBack(false)
    const timer = setTimeout(() => setCanGoBack(true), WAIT_BACK_BUTTON_DELAY_MS)
    return () => clearTimeout(timer)
  }, [mode])

  const apply = (outcome: DialogOutcome) => {
    switch (outcome.next) {
      case 'close':
        onClose()
        break
      case 'stay':
        setMode({ kind: 'form' })
        break
      case 'wait':
        setMode({ kind: 'wait' })
        break
      case 'show':
        onShow(outcome.dialog)
        break
      case 'confirm_url':
        setMode({ kind: 'url', url: outcome.url, after: outcome.after })
        break
      case 'error':
        setError(outcome.message)
        setMode({ kind: 'form' })
        break
    }
  }

  const guard = (run: () => DialogOutcome) => {
    setError(null)
    try {
      apply(run())
    } catch (err) {
      console.error(err)
      apply({ next: 'error', message: errorMessage(err) })
    }
  }

  const press = (button: DialogButton) => guard(() => runButton(dialog, button, values, effects))

  const escape = () => {
    if (mode.kind === 'url') {
      setMode({ kind: 'form' })
    } else if (mode.kind === 'wait') {
      if (canGoBack) onClose()
    } else {
      guard(() => runEscape(dialog, values, effects))
    }
  }
  const escapeRef = useRef(escape)
  escapeRef.current = escape

  useEffect(() => {
    if (!active) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Escape' && e.key !== 'Escape') return
      // the dialog decides (can_close_with_escape); the game's own Escape handling must not close it or the screen under it
      e.preventDefault()
      e.stopImmediatePropagation()
      escapeRef.current()
    }
    window.addEventListener('keydown', onKeyDown, { capture: true })
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true })
  }, [active])

  const width = contentWidth(dialog, layout)
  const titleId = 'nl-dialog-title'
  // no inputs: the first button takes the focus (Enter presses it)
  const focusButton = dialog.inputs.length === 0 && !embedded

  const card = <section className={`${ui.card} ${styles.card}`} style={{ '--card-width': `calc(${width} * 1.5px + 50px)` } as CSSProperties} data-testid='dialog' data-dialog-type={dialog.type}>
    <h1 id={titleId} className={styles.title}><DialogText value={dialog.title} /></h1>

    {mode.kind === 'form' && <>
      {dialog.body.length > 0 && <div className={styles.body}>{dialog.body.map((body, index) => <BodyElement key={index} body={body} />)}</div>}
      {dialog.inputs.length > 0 && <div className={styles.inputs}>
        {dialog.inputs.map((input, index) => <InputField
          key={input.key}
          input={input}
          value={values[input.key] ?? ''}
          autoFocus={index === 0 && !embedded}
          onChange={value => setValues(current => ({ ...current, [input.key]: value }))}
        />)}
      </div>}
      {layout.grid.length > 0 && <div className={styles.grid} style={vars({ columns: layout.columns })}>
        {layout.grid.map((button, index) => <ButtonView key={index} button={button} primary onPress={() => press(button)} testId={`dialog-button-${index}`} autoFocus={focusButton && index === 0} />)}
      </div>}
      {layout.problems.length > 0 && <ul className={styles.problems} data-testid='dialog-problems'>
        {layout.problems.map((problem, index) => <li key={index}>Nie można pokazać: {problem}</li>)}
      </ul>}
      {error && <p className={styles.error} role='alert' data-testid='dialog-error'>{error}</p>}
      {layout.footer.length > 0 && <div className={styles.footerButtons}>
        {layout.footer.map((button, index) => <ButtonView
          key={index}
          button={button}
          primary={dialog.type === 'confirmation' ? index === 0 : layout.grid.length === 0}
          onPress={() => press(button)}
          testId={`dialog-footer-${index}`}
          autoFocus={focusButton && layout.grid.length === 0 && index === 0}
        />)}
      </div>}
    </>}

    {mode.kind === 'wait' && <div className={styles.waiting} data-testid='dialog-waiting'>
      <div className={styles.spinner} aria-hidden />
      <p className={styles.message} style={vars({ w: 250 })}>Czekam na odpowiedź serwera…</p>
      {canGoBack && <button type='button' className={ui.secondary} onClick={onClose}>Wróć</button>}
    </div>}

    {mode.kind === 'url' && <div className={styles.waiting} data-testid='dialog-url-confirm'>
      <p className={styles.message} style={vars({ w: 300 })}>Czy chcesz otworzyć ten link lub skopiować go do schowka?</p>
      <div className={styles.url}>{mode.url}</div>
      <p className={styles.warning}>Nigdy nie otwieraj linków od osób, którym nie ufasz!</p>
      <div className={styles.footerButtons}>
        <button
          type='button' className={ui.primary} autoFocus onClick={() => {
            openURL(mode.url)
            apply({ next: mode.after })
          }}>Otwórz</button>
        <button
          type='button' className={ui.secondary} onClick={() => guard(() => {
            effects.copyToClipboard(mode.url)
            return { next: mode.after }
          })}>Kopiuj</button>
        <button type='button' className={ui.secondary} onClick={() => setMode({ kind: 'form' })}>Anuluj</button>
      </div>
    </div>}
  </section>

  if (embedded) return card

  return <div className={overlay.overlay} role='dialog' aria-modal='true' aria-labelledby={titleId}>
    <div className={overlay.center}>{card}</div>
    <Footer />
  </div>
}
