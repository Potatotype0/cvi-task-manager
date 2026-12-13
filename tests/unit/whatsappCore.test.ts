import { describe, expect, it } from 'vitest'
import { actionText, cleanParam, deadlineText, plainMessage, templateMessage, toWhatsAppNumber } from '../../supabase/functions/_shared/whatsappCore'
import { hashLinkFromQuery } from '@/app/deepLink'

describe('WhatsApp numbers', () => {
  it('turns Iraqi local numbers into international ones', () => {
    expect(toWhatsAppNumber('07701234567')).toBe('9647701234567')
    expect(toWhatsAppNumber('0770 123 4567')).toBe('9647701234567')
    expect(toWhatsAppNumber('+964 770 123 4567')).toBe('9647701234567')
    expect(toWhatsAppNumber('00964-770-123-4567')).toBe('9647701234567')
    expect(toWhatsAppNumber('7701234567')).toBe('9647701234567')
  })
  it('skips missing or broken numbers', () => {
    expect(toWhatsAppNumber(null)).toBeNull()
    expect(toWhatsAppNumber('')).toBeNull()
    expect(toWhatsAppNumber('0770')).toBeNull()
  })
})

describe('WhatsApp message', () => {
  it('cleans values WhatsApp would refuse', () => {
    expect(cleanParam('  line one\nline\ttwo   three ')).toBe('line one line two three')
    expect(cleanParam('')).toBe('—')
    expect(cleanParam('x'.repeat(200), 10)).toHaveLength(10)
  })
  it('says who gave or added', () => {
    expect(actionText('assigned', 'Mahmood')).toBe('Mahmood كلّفك بمهمة جديدة')
    expect(actionText('tagged', 'Adel')).toBe('Adel أضافك إلى مهمة')
    expect(actionText('assigned', null)).toBe('كُلّفت بمهمة جديدة')
  })
  it('writes the deadline in Baghdad time', () => {
    expect(deadlineText(null)).toBe('بدون موعد محدد')
    // 13:00 UTC is 4 pm in Baghdad.
    expect(deadlineText('2026-12-14T13:00:00Z')).toMatch(/4[:٫]00|٤[:٫]٠٠/)
  })
  it('writes one plain message with a link to the task', () => {
    const text = plainMessage({
      name: 'Reda', kind: 'assigned', giver: 'Mahmood', title: 'Site visit\nfloor 2', dueAt: null,
      taskId: '11111111-2222-3333-4444-555555555555', site: 'https://cvi-task-manager.pages.dev/',
    })
    expect(text).toBe([
      'مرحباً Reda،',
      'Mahmood كلّفك بمهمة جديدة:',
      '«Site visit floor 2»',
      'موعد التسليم: بدون موعد محدد',
      'فتح المهمة: https://cvi-task-manager.pages.dev/?task=11111111-2222-3333-4444-555555555555',
    ].join('\n'))
  })
  it('builds the template body with four values and the task button', () => {
    const m = templateMessage({
      to: '9647701234567', template: 'cvi_task', language: 'ar', name: 'Reda', kind: 'tagged',
      giver: 'Mahmood', title: 'Site visit\nfloor 2', dueAt: null, taskId: '11111111-2222-3333-4444-555555555555',
    })
    expect(m.to).toBe('9647701234567')
    expect(m.template.name).toBe('cvi_task')
    const [body, button] = m.template.components
    expect(body.parameters.map((p) => p.text)).toEqual(['Reda', 'Mahmood أضافك إلى مهمة', 'Site visit floor 2', 'بدون موعد محدد'])
    expect(button).toMatchObject({ type: 'button', sub_type: 'url', index: '0' })
    expect(button.parameters[0].text).toBe('11111111-2222-3333-4444-555555555555')
  })
})

describe('send-push carries the same core', () => {
  it('index.ts has an exact copy of _shared/whatsappCore.ts (one file to paste in the dashboard)', async () => {
    const { readFileSync } = await import('node:fs')
    const norm = (s: string) => s.replace(/\r\n/g, '\n')
    const core = norm(readFileSync('supabase/functions/_shared/whatsappCore.ts', 'utf8')).split('\n')
      .filter((l) => !l.startsWith('// WhatsApp helpers shared')).join('\n').trim()
    const fn = norm(readFileSync('supabase/functions/send-push/index.ts', 'utf8'))
    const copy = fn.split('tests/unit/whatsappCore.test.ts\n')[1]?.split('// ── end of whatsapp core ──')[0].trim()
    expect(copy).toBe(core)
  })
})

describe('links from WhatsApp', () => {
  const id = '11111111-2222-3333-4444-555555555555'
  it('turns /?task=<id> into the hash route', () => {
    expect(hashLinkFromQuery({ pathname: '/', search: `?task=${id}`, hash: '' })).toBe(`/#/?task=${id}`)
  })
  it('leaves normal addresses alone', () => {
    expect(hashLinkFromQuery({ pathname: '/', search: '', hash: '' })).toBeNull()
    expect(hashLinkFromQuery({ pathname: '/', search: `?task=${id}`, hash: '#/projects' })).toBeNull()
    expect(hashLinkFromQuery({ pathname: '/', search: '?task=<script>', hash: '' })).toBeNull()
  })
})
