export type OutputMatch = { text: string; position: number; index: number };

export class TerminalOutput {
  readonly #decoder = new TextDecoder();
  #text = '';
  #base = 0;
  #state: 'text' | 'esc' | 'csi' | 'osc' | 'osc-end' | 'charset' = 'text';
  #listeners = new Set<() => void>();

  get position() { return this.#base + this.#text.length; }

  push(bytes: Uint8Array) {
    let text = '';
    for (const char of this.#decoder.decode(bytes, { stream: true })) {
      if (this.#state === 'text') {
        if (char === '\x1b') this.#state = 'esc';
        else if (char >= ' ' || char === '\r' || char === '\n' || char === '\t') text += char;
      } else if (this.#state === 'esc') {
        this.#state = char === '[' ? 'csi' : ']PX^_'.includes(char) ? 'osc'
          : '()#%*+'.includes(char) ? 'charset' : 'text';
      } else if (this.#state === 'csi') {
        if (char >= '@' && char <= '~') this.#state = 'text';
      } else if (this.#state === 'osc') {
        if (char === '\x07') this.#state = 'text';
        else if (char === '\x1b') this.#state = 'osc-end';
      } else if (this.#state === 'osc-end') {
        this.#state = char === '\\' ? 'text' : 'osc';
      } else this.#state = 'text';
    }
    if (!text) return '';
    this.#text += text;
    const extra = Math.max(0, this.#text.length - 1024 * 1024);
    this.#base += extra;
    this.#text = this.#text.slice(extra);
    for (const listener of this.#listeners) listener();
    return text;
  }

  wait(from: number, prompts: (string | RegExp)[], timeout: number, signal: AbortSignal): Promise<OutputMatch> {
    return new Promise((resolve, reject) => {
      let timer: number | undefined;
      const finish = (match?: OutputMatch) => {
        this.#listeners.delete(check);
        signal.removeEventListener('abort', abort);
        window.clearTimeout(timer);
        if (match) resolve(match);
        else reject('sessionClosed');
      };
      const abort = () => finish();
      const scan = (last: boolean) => {
        const start = Math.max(0, from - this.#base);
        const text = this.#text.slice(start);
        let found = -1;
        let at = text.length;
        let length = 0;
        prompts.forEach((prompt, index) => {
          const match = typeof prompt === 'string' ? undefined : prompt.exec(text);
          const position = typeof prompt === 'string' ? text.indexOf(prompt) : match?.index ?? -1;
          if (position >= 0 && position < at) {
            found = index;
            at = position;
            length = typeof prompt === 'string' ? prompt.length : match?.[0].length ?? 0;
          }
        });
        if (found >= 0 || last) finish({
          text: text.slice(0, at), index: found + 1,
          position: this.#base + start + at + length,
        });
      };
      const check = () => scan(false);
      if (signal.aborted) { abort(); return; }
      this.#listeners.add(check);
      signal.addEventListener('abort', abort, { once: true });
      if (timeout) timer = window.setTimeout(() => scan(true), timeout);
      check();
    });
  }
}
