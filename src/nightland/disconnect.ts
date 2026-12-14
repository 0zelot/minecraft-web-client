/** Leave the server and go back to the start screen (a full reload drops the world and every listener) */
export const disconnect = () => {
  window.history.replaceState({}, '', `${window.location.pathname}`) // remove qs
  bot?.end('Opuszczono serwer')
  location.reload()
}
