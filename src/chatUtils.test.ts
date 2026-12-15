import { test, expect } from 'vitest'
import mcData from 'minecraft-data'
import { formatMessage, isAllowedChatCharacter, isStringAllowed } from './chatUtils'

//@ts-expect-error
globalThis.loadedData ??= mcData('1.20.1')

const mapIncludeDefined = (props) => {
  return (x) => {
    return Object.fromEntries(Object.entries(x).filter(([k, v]) => v !== undefined && props.includes(k)))
  }
}

test('formatMessage', () => {
  const result = formatMessage({
    'json': {
      'translate': 'chat.type.announcement',
      'with': [
        {
          'text': 'Server'
        },
        {
          'text': '§cf'
        }
      ]
    },
    'translate': 'chat.type.announcement',
    'with': [
      {
        'json': {
          'text': 'Server'
        },
        'text': 'Server'
      },
      {
        'json': {
          'text': '§cf'
        },
        'text': '§cf'
      }
    ]
  }).map(mapIncludeDefined(['text', 'color']))
  expect(result).toMatchInlineSnapshot(`
    [
      {
        "text": "[",
      },
      {
        "text": "Server",
      },
      {
        "text": "] ",
      },
      {
        "text": "",
      },
      {
        "color": "red",
        "text": "f",
      },
      {
        "text": "",
      },
    ]
  `)
})

test('isAllowedChatCharacter', () => {
  expect(isAllowedChatCharacter('a')).toBe(true)
  expect(isAllowedChatCharacter('a')).toBe(true)
  expect(isAllowedChatCharacter('§')).toBe(false)
  expect(isAllowedChatCharacter(' ')).toBe(true)
  expect(isStringAllowed('a§b')).toMatchObject({
    valid: false,
    clean: 'ab',
    invalid: ['§']
  })
  expect(isStringAllowed('aツ')).toMatchObject({
    valid: true,
  })
  expect(isStringAllowed('a🟢')).toMatchObject({
    valid: true,
  })
})

const plain = (message) => formatMessage(message).map(part => part.text).join('')

test('formatMessage: own Polish texts, numbered arguments', () => {
  expect(plain({ translate: 'multiplayer.player.joined', with: [{ text: 'Player1' }] })).toBe('Player1 dołącza do gry')
  // the Polish text puts the killer (%2$s) first
  expect(plain({ translate: 'death.attack.player', with: ['Victim', 'Killer'] })).toBe('Killer zabija Victim')
  expect(plain({ translate: 'death.attack.player.item', with: ['A', 'B', { translate: 'item.minecraft.diamond_sword' }] })).toBe('B zabija A (broń: Diamond Sword)')
})

test('formatMessage: unknown keys keep what the server sent', () => {
  // the component's own fallback first
  expect(plain({ translate: 'nightland.unknown', fallback: 'Text %s', with: ['X'] })).toBe('Text X')
  // otherwise the key and every argument
  expect(plain({ translate: 'nightland.unknown', with: ['error', { text: '42' }] })).toBe('nightland.unknown [error, 42]')
  expect(plain({ translate: 'nightland.unknown' })).toBe('nightland.unknown')
  // the game's English texts are never used, even when the data has them
  expect((globalThis as any).loadedData.language['menu.quit']).toBeTruthy()
  expect(plain({ translate: 'menu.quit' })).toBe('menu.quit')
})

test('formatMessage: registry names and %%', () => {
  expect(plain({ translate: 'block.minecraft.stone' })).toBe('Stone')
  expect(plain({ translate: 'entity.minecraft.zombie' })).toBe('Zombie')
  expect(plain({ translate: 'item.minecraft.not_in_registry' })).toBe('Not in registry')
  expect(plain({ translate: 'advancements.story.mine_stone.title' })).toBe('Mine stone')
  expect(plain({ translate: 'x', fallback: '%s%% gotowe', with: ['50'] })).toBe('50% gotowe')
})
