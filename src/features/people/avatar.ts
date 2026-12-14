import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import i18n from '@/i18n'
import { errorKey, supabase } from '@/lib/supabase'

const BUCKET = 'avatars'
const SIZE = 400 // sharp enough for the big picture in the profile window

/** The picture's public address, or null for initials. */
export const avatarUrl = (path: string | null | undefined) =>
  path ? supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl : null

/** Crop the middle square and shrink to a 400 px JPEG (tens of KB). */
async function square(file: File): Promise<Blob> {
  const img = await createImageBitmap(file)
  const side = Math.min(img.width, img.height)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = SIZE
  canvas.getContext('2d')!.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, SIZE, SIZE)
  img.close()
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('image'))), 'image/jpeg', 0.85))
}

/** Set (or with file null, clear) a person's picture: your own, or anyone's for the admin (0037). */
export function useSetAvatar() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ userId, file, old }: { userId: string; file: File | null; old?: string | null }) => {
      let path: string | null = null
      if (file) {
        if (!file.type.startsWith('image/')) throw new Error('image')
        path = `${userId}/${Date.now()}.jpg`
        const { error } = await supabase.storage.from(BUCKET).upload(path, await square(file), { contentType: 'image/jpeg' })
        if (error) throw error
      }
      const { error } = await supabase.rpc('set_avatar', { p_user: userId, p_path: path })
      if (error) throw error
      if (old) await supabase.storage.from(BUCKET).remove([old]) // best effort: the old picture is no longer used
    },
    onError: (e) => toast.error(i18n.t(errorKey(e))),
    onSuccess: () => toast.success(i18n.t('avatar.saved')),
    onSettled: () => qc.invalidateQueries({ queryKey: ['profiles'] }),
  })
}

/** Ask for an image file, then hand it on. */
export function pickImage(onFile: (f: File) => void) {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = 'image/*'
  input.onchange = () => { const f = input.files?.[0]; if (f) onFile(f) }
  input.click()
}
