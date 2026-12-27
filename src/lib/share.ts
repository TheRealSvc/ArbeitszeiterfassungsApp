import { Capacitor } from '@capacitor/core'
import { Directory, Filesystem } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'

const MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

function toBase64(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

/** Android: write to cache and open the share sheet. Browser: plain download. */
export async function saveAndShare(name: string, bytes: Uint8Array): Promise<void> {
  if (!Capacitor.isNativePlatform()) {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([bytes as BlobPart], { type: MIME }))
    a.download = name
    a.click()
    return
  }
  const { uri } = await Filesystem.writeFile({ path: name, data: toBase64(bytes), directory: Directory.Cache })
  await Share.share({ title: name, url: uri, dialogTitle: 'Send timesheet' })
}
