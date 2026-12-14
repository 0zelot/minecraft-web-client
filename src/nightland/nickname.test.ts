import { describe, expect, it } from 'vitest'
import { loadSavedNickname, saveNickname, validateNickname } from './nickname'

describe('validateNickname', () => {
  it('accepts 3-16 characters of A-Z, digits and _', () => {
    expect(validateNickname('abc')).toEqual({ valid: true, nickname: 'abc' })
    expect(validateNickname('Gracz_2026')).toEqual({ valid: true, nickname: 'Gracz_2026' })
    expect(validateNickname('a'.repeat(16))).toEqual({ valid: true, nickname: 'a'.repeat(16) })
  })

  it('trims surrounding spaces', () => {
    expect(validateNickname('  Nocny  ')).toEqual({ valid: true, nickname: 'Nocny' })
  })

  it('rejects empty, too short and too long nicks', () => {
    expect(validateNickname('   ')).toMatchObject({ valid: false, error: 'Wpisz nick.' })
    expect(validateNickname('ab')).toMatchObject({ valid: false, error: expect.stringContaining('za krótki') })
    expect(validateNickname('a'.repeat(17))).toMatchObject({ valid: false, error: expect.stringContaining('za długi') })
  })

  it('names the characters that are not allowed', () => {
    const result = validateNickname('Żółw gracz')
    expect(result.valid).toBe(false)
    if (result.valid) return
    expect(result.error).toContain('„Ż”')
    expect(result.error).toContain('spacja')
    expect(validateNickname('nick-name').valid).toBe(false)
    expect(validateNickname('nick.name').valid).toBe(false)
  })
})

describe('saved nickname', () => {
  it('round-trips through storage', () => {
    const data = new Map<string, string>()
    const storage = { getItem: (key: string) => data.get(key) ?? null, setItem (key: string, value: string) { data.set(key, value) } }
    expect(loadSavedNickname(storage)).toBe('')
    saveNickname('Nocny', storage)
    expect(loadSavedNickname(storage)).toBe('Nocny')
  })

  it('does not throw when storage throws', () => {
    const storage = {
      getItem () { throw new Error('SecurityError') },
      setItem () { throw new Error('QuotaExceededError') }
    }
    expect(loadSavedNickname(storage)).toBe('')
    expect(() => saveNickname('Nocny', storage)).not.toThrow()
  })
})
