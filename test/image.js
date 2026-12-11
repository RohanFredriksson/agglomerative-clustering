// Bare RGBA bytes as an image object, which 5.0 needs: one row unless a width is given.
export const rgba = (data, width = data.length / 4, height = width === 0 ? 0 : data.length / 4 / width) => ({ data, format: 'rgba', width, height });
// The same for RGB bytes.
export const rgb = (data, width = data.length / 3, height = width === 0 ? 0 : data.length / 3 / width) => ({ data, format: 'rgb', width, height });
// A result as plain data for toEqual: a Palette or Clustering becomes its toJSON(), recursively through objects. (Deep
// equality iterates what is iterable, and iterating a Palette or Clustering throws.)
export const plain = (value) => {
    if (value === null || typeof value !== 'object' || ArrayBuffer.isView(value)) {return value;}
    if (typeof value.toJSON === 'function' && 'colorSpace' in value) {return value.toJSON();}
    if (Array.isArray(value)) {return value.map(plain);}
    if (Object.getPrototypeOf(value) !== Object.prototype) {return value;}
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, plain(item)]));
};
