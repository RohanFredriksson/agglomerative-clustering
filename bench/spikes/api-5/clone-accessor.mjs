// Which kinds of property a structured clone carries: an own accessor and an own data property do, a prototype getter does not.
import v8 from 'node:v8';
import { MessageChannel } from 'node:worker_threads';
class A { #b; constructor(b){ this.#b = b; Object.defineProperty(this, 'bytes', { enumerable: true, get: () => this.#b.slice() }); } }
class P { #b; constructor(b){ this.#b = b; } get bytes(){ return this.#b.slice(); } }
class D { constructor(b){ this.bytes = b; } }
const b = new Uint8Array([1,2,3]);
for (const [name, v] of [['own accessor', new A(b)], ['prototype getter', new P(b)], ['own data', new D(b)]]) {
  const sc = structuredClone(v);
  const v8c = v8.deserialize(v8.serialize(v));
  const ch = new MessageChannel(); const got = await new Promise((r) => { ch.port2.once('message', r); ch.port1.postMessage(v); }); ch.port1.close();
  console.log(name, '| structuredClone:', JSON.stringify(sc.bytes && [...sc.bytes]), '| v8:', JSON.stringify(v8c.bytes && [...v8c.bytes]), '| postMessage:', JSON.stringify(got.bytes && [...got.bytes]));
}
