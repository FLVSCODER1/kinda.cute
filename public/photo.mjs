export function verificationPhotoInfo(file) {
  if (!file) return { details: '', error: 'Choose a new photo with the written code.' }
  const { size, type } = file
  const details = `${size.toLocaleString('en-US')} bytes · ${type || 'unknown type'}`
  const errors = []
  if (size < 4) errors.push('The file is empty or incomplete. Retake the photo.')
  if (size > 2 * 1024 * 1024) errors.push('Too large. Choose a JPEG up to 2 MB (2,097,152 bytes).')
  if (!type) errors.push('Your browser could not identify the format. Choose a JPEG.')
  else if (type !== 'image/jpeg') errors.push('Unsupported format. Choose a JPEG (image/jpeg).')
  return { details, error: errors.join(' ') }
}

export async function localPhoto(file, signal, maxDataUrlLength = Number.POSITIVE_INFINITY) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024) {
    throw new Error('Choose a JPG, PNG, or WebP image up to 10 MB.')
  }
  const image = new Image()
  const url = URL.createObjectURL(file)
  const stop = () => image.removeAttribute('src')
  signal.addEventListener('abort', stop, { once: true })
  try {
    image.src = url
    await image.decode()
    signal.throwIfAborted()
    if (!image.naturalWidth || !image.naturalHeight || image.naturalWidth * image.naturalHeight > 40_000_000) {
      throw new Error('Image dimensions are too large.')
    }

    const canvas = document.createElement('canvas')
    let maxEdge = Math.min(1080, Math.max(image.naturalWidth, image.naturalHeight))
    let quality = 0.86
    for (let attempt = 0; attempt < 12; attempt++) {
      const scale = Math.min(1, maxEdge / Math.max(image.naturalWidth, image.naturalHeight))
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
      const context = canvas.getContext('2d')
      if (!context) throw new Error('Could not process this image.')
      context.drawImage(image, 0, 0, canvas.width, canvas.height)
      const photo = canvas.toDataURL('image/jpeg', quality)
      signal.throwIfAborted()
      if (photo.length <= maxDataUrlLength) return photo
      if (quality > 0.62) quality -= 0.12
      else {
        maxEdge = Math.max(320, Math.round(maxEdge * 0.8))
        quality = 0.86
      }
    }
    throw new Error('This image is too large to save. Choose a smaller image.')
  } finally {
    signal.removeEventListener('abort', stop)
    URL.revokeObjectURL(url)
  }
}
