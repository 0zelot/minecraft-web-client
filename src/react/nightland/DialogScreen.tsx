import { useSnapshot } from 'valtio'
import { closeDialog, DIALOG_MODAL, dialogState, openDialog } from '../../nightland/dialogs/client'
import { useIsModalActive } from '../utilsApp'
import { NightlandLayer } from './NightlandLayer'
import { DialogView } from './DialogView'

// The server's dialog over the game (or the loading screen, in the configuration phase). Escape is the dialog's own business
// (can_close_with_escape), so the modal is not closed by the game's Escape handling (globalState.ts).

export default () => {
  const isOnTop = useIsModalActive(DIALOG_MODAL)
  const { current } = useSnapshot(dialogState)
  if (!isOnTop || !current) return null
  const { controller } = dialogState.current!
  return <NightlandLayer>
    <DialogView
      key={current.key}
      dialog={dialogState.current!.dialog}
      effects={controller.effects}
      lookup={controller.lookup}
      onClose={closeDialog}
      onShow={dialog => openDialog(dialog, controller)}
    />
  </NightlandLayer>
}
