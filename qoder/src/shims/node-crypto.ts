export function randomUUID(): string {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function randomBytes(size: number): { toString(enc?: string): string } {
  const bytes = new Uint8Array(size);
  globalThis.crypto?.getRandomValues?.(bytes);
  return {
    toString() {
      return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    },
  };
}

export function createHash(_alg: string) {
  let buf = '';
  return {
    update(data: string) {
      buf += String(data);
      return this;
    },
    digest(_enc?: string) {
      let h1 = 0xdeadbeef ^ buf.length;
      let h2 = 0x41c6ce57 ^ buf.length;
      for (let i = 0; i < buf.length; i++) {
        const ch = buf.charCodeAt(i);
        h1 = Math.imul(h1 ^ ch, 2654435761);
        h2 = Math.imul(h2 ^ ch, 1597334677);
      }
      h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
      h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
      return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
    },
  };
}

export default { randomUUID, randomBytes, createHash };
