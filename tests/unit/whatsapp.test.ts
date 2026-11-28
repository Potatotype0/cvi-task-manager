import { describe, expect, it } from 'vitest'
import { whatsappLink } from '@/features/tasks/whatsapp'

describe('WhatsApp button link', () => {
  it('turns an Iraqi local number into the international form', () => {
    expect(whatsappLink('0770 123 4567', 'x')).toBe('https://wa.me/9647701234567?text=x')
  })
  it('keeps a number already in international form', () => {
    expect(whatsappLink('+964 770 123 4567', 'x')).toBe('https://wa.me/9647701234567?text=x')
    expect(whatsappLink('009647701234567', 'x')).toBe('https://wa.me/9647701234567?text=x')
  })
  it('encodes Arabic text and new lines', () => {
    expect(whatsappLink(null, 'مهمة\nجديدة')).toBe(`https://wa.me/?text=${encodeURIComponent('مهمة\nجديدة')}`)
  })
  it('opens the contact picker when there is no usable number', () => {
    expect(whatsappLink('', 'x')).toBe('https://wa.me/?text=x')
    expect(whatsappLink('12', 'x')).toBe('https://wa.me/?text=x')
  })
})
