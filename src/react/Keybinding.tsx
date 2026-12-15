import { AllKeyCodes } from 'contro-max'
import { useState, useEffect } from 'react'
import { keyNamePl } from '../nightland/lang/keybindings'
import triangle from './gamepad_icons/triangle.svg'
import square from './gamepad_icons/square.svg'
import circle from './gamepad_icons/circle.svg'
import cross from './gamepad_icons/cross.svg'
import { parseBindingName } from './parseKeybindingName'


type Props = {
  type: 'keyboard' | 'gamepad',
  val: AllKeyCodes,
  isPS?: boolean
}

export default ({ type, val, isPS }: Props) => {
  const [bindName, setBindName] = useState('')

  async function setBind () {
    setBindName(val)
    const bind = type === 'keyboard' ? await parseBindingName(val) : isPS && buttonsMap[val] ? buttonsMap[val] : val
    setBindName(keyNamePl(bind))
  }

  useEffect(() => {
    void setBind()
  }, [type, val, isPS])

  return <>
    {bindName}
  </>
}

const buttonsMap = {
  'A': cross,
  'B': circle,
  'X': square,
  'Y': triangle
}
