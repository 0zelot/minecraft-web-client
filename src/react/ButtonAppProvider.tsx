import { ButtonProvider } from './Button'

// no click sound: the game's own sound may not be in the build, and NightLand has none of its own yet
export default ({ children }) => {
  return <ButtonProvider onClick={() => {}}>{children}</ButtonProvider>
}
