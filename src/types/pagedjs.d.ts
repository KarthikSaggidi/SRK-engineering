declare module 'pagedjs' {
  export class Previewer {
    chunker: { destroy: () => void; stop: () => void };
    polisher: { destroy: () => void };
    preview(
      content: DocumentFragment,
      styles: Record<string, string>[],
      target: HTMLElement,
    ): Promise<{ pages: unknown[] }>;
  }
}
