export const guessProblem = (errorMessage: string) => {
  if (errorMessage.endsWith('Socket error: ECONNREFUSED')) {
    return 'Serwer gry najpewniej jest wyłączony.'
  }
  // a script chunk of an older build is gone from the server (new release deployed while this page was open)
  if (/chunkloaderror|loading (css )?chunk \S+ failed|failed to fetch dynamically imported module|importing a module script failed/i.test(errorMessage)) {
    return 'Klient został zaktualizowany, gdy ta strona była otwarta: odśwież stronę.'
  }
}
