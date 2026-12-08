export class PdfAssemblyError extends Error {
  readonly exitCode = 3

  constructor(message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'PdfAssemblyError'
  }
}

export class OutputWriteError extends Error {
  readonly exitCode = 4

  constructor(message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'OutputWriteError'
  }
}

export class NoPagesRenderedError extends Error {
  readonly exitCode = 5

  constructor(message = 'No crawled pages could be rendered.') {
    super(message)
    this.name = 'NoPagesRenderedError'
  }
}
