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

describe('task message', () => {
  it('carries title, deadline and a link back to the task', async () => {
    const { taskMessage } = await import('@/features/tasks/whatsapp')
    expect(taskMessage('Facade sheet', 'Tue 1 Dec', 'abc', 'https://cvi-tasks.pages.dev/'))
      .toBe('Facade sheet\nTue 1 Dec\nhttps://cvi-tasks.pages.dev/#/?task=abc')
    expect(taskMessage('Facade sheet', null, 'abc', 'https://x/')).toBe('Facade sheet\nhttps://x/#/?task=abc')
  })
})
