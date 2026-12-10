// Bare RGBA bytes as an image object, which 5.0 needs: one row unless a width is given.
export const rgba = (data, width = data.length / 4, height = width === 0 ? 0 : data.length / 4 / width) => ({ data, format: 'rgba', width, height });
// The same for RGB bytes.
export const rgb = (data, width = data.length / 3, height = width === 0 ? 0 : data.length / 3 / width) => ({ data, format: 'rgb', width, height });
