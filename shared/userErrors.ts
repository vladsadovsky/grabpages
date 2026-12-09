import { z } from 'zod'

/**
 * A plain-language explanation of a failure. `message` says what happened,
 * `suggestion` says what the user can do about it, and `technical` keeps the
 * raw detail for bug reports and the manifest.
 */
export interface UserError {
  message: string
  suggestion?: string
  technical?: string
}

const IPC_PREFIX = /^Error invoking remote method '[^']+': (?:[A-Za-z]*Error: )?/

const CHROMIUM_ERRORS: Record<string, UserError> = {
  ERR_NAME_NOT_RESOLVED: {
    message: 'The site address could not be found.',
    suggestion: 'Check the URL for typos and confirm your internet connection is working.',
  },
  ERR_NAME_RESOLUTION_FAILED: {
    message: 'The site address could not be looked up.',
    suggestion: 'Check your internet or DNS connection, then try again.',
  },
  ERR_INTERNET_DISCONNECTED: {
    message: 'There is no internet connection.',
    suggestion: 'Reconnect to the internet and try again.',
  },
  ERR_NETWORK_ACCESS_DENIED: {
    message: 'Network access was denied.',
    suggestion: 'Check firewall, proxy, or VPN settings that may block this site.',
  },
  ERR_CONNECTION_REFUSED: {
    message: 'The site refused the connection.',
    suggestion: 'The site may be down or blocking automated access. Try again later.',
  },
  ERR_CONNECTION_TIMED_OUT: {
    message: 'The connection to the site timed out.',
    suggestion: 'Check your connection, or increase the timeout and try again.',
  },
  ERR_TIMED_OUT: {
    message: 'The site took too long to respond.',
    suggestion: 'Increase the timeout in the crawl options and try again.',
  },
  ERR_CONNECTION_RESET: {
    message: 'The connection to the site was interrupted.',
    suggestion: 'Try again. If it keeps happening, the site may be limiting automated access.',
  },
  ERR_CONNECTION_CLOSED: {
    message: 'The site closed the connection before the page loaded.',
    suggestion: 'Try again later.',
  },
  ERR_CONNECTION_ABORTED: {
    message: 'The connection to the site was aborted.',
    suggestion: 'Try again later.',
  },
  ERR_CONNECTION_FAILED: {
    message: 'Could not connect to the site.',
    suggestion: 'Check the URL and your internet connection, then try again.',
  },
  ERR_ADDRESS_UNREACHABLE: {
    message: 'The site address is unreachable from this computer.',
    suggestion: 'Check your network connection, VPN, or proxy settings.',
  },
  ERR_SSL_PROTOCOL_ERROR: {
    message: 'The site has a secure connection (HTTPS) problem.',
    suggestion: 'The site may be misconfigured. Try again later.',
  },
  ERR_SSL_VERSION_OR_CIPHER_MISMATCH: {
    message: 'The site uses a secure connection setup this computer cannot use.',
    suggestion: 'The site may be misconfigured. Try again later.',
  },
  ERR_CERT_COMMON_NAME_INVALID: {
    message: 'The site’s security certificate is for a different address.',
    suggestion: 'Check that the URL is the correct address for this site.',
  },
  ERR_CERT_DATE_INVALID: {
    message: 'The site’s security certificate has expired or is not valid yet.',
    suggestion: 'The site owner needs to renew its certificate.',
  },
  ERR_CERT_AUTHORITY_INVALID: {
    message: 'The site’s security certificate is not trusted.',
    suggestion: 'The site may use an unknown or private certificate. Check the URL before continuing.',
  },
  ERR_CERT_SELF_SIGNED: {
    message: 'The site uses a self-signed security certificate.',
    suggestion: 'Only crawl sites you trust.',
  },
  ERR_CERT_REVOKED: {
    message: 'The site’s security certificate has been revoked.',
    suggestion: 'Do not trust this site until its owner fixes the certificate.',
  },
  ERR_TOO_MANY_REDIRECTS: {
    message: 'The site redirected too many times.',
    suggestion: 'Open the page in a browser to check where it leads.',
  },
  ERR_EMPTY_RESPONSE: {
    message: 'The site returned an empty page.',
    suggestion: 'Try again later.',
  },
  ERR_INVALID_RESPONSE: {
    message: 'The site sent a response GrabPages could not read.',
    suggestion: 'Try again later.',
  },
  ERR_HTTP_RESPONSE_CODE_FAILURE: {
    message: 'The site returned an error instead of the page.',
    suggestion: 'Check the URL, or try again later.',
  },
  ERR_UNKNOWN_URL_SCHEME: {
    message: 'The link uses an address type GrabPages cannot open.',
    suggestion: 'Use an http:// or https:// address.',
  },
  ERR_DISALLOWED_URL_SCHEME: {
    message: 'The link uses an address type GrabPages cannot open.',
    suggestion: 'Use an http:// or https:// address.',
  },
  ERR_BLOCKED_BY_CLIENT: {
    message: 'The page was blocked by a content or privacy blocker.',
    suggestion: 'Check any ad or privacy blocking settings.',
  },
  ERR_ABORTED: {
    message: 'Loading the page was stopped.',
    suggestion: 'Try again.',
  },
}

const NODE_FILE_ERRORS: Record<string, UserError> = {
  EACCES: {
    message: 'GrabPages does not have permission to save the PDF in that location.',
    suggestion: 'Choose a different folder, such as Documents or Desktop.',
  },
  EPERM: {
    message: 'GrabPages does not have permission to save the PDF in that location.',
    suggestion: 'Choose a different folder, such as Documents or Desktop.',
  },
  EROFS: {
    message: 'The output folder is read-only.',
    suggestion: 'Choose a different folder.',
  },
  ENOSPC: {
    message: 'There is not enough free disk space to save the PDF.',
    suggestion: 'Free up some space or choose a different drive.',
  },
  EBUSY: {
    message: 'The PDF file is open in another program.',
    suggestion: 'Close it in that program, then try again.',
  },
  EISDIR: {
    message: 'The output path is a folder, not a PDF file.',
    suggestion: 'Choose a file name ending in .pdf.',
  },
  ENOENT: {
    message: 'The output location could not be found.',
    suggestion: 'Choose the output file again.',
  },
  ENAMETOOLONG: {
    message: 'The file name or folder path is too long.',
    suggestion: 'Choose a shorter file name or folder.',
  },
}

const ROBOTS_BLOCKED: UserError = {
  message: 'The site’s robots.txt file blocks GrabPages from this page, so it was skipped.',
  suggestion:
    'If you are allowed to copy this site, turn off “Respect robots.txt” in the crawl options and try again.',
}

/** Converts any thrown value into a message a person can act on. */
export function describeError(error: unknown): UserError {
  if (error instanceof z.ZodError) {
    const issue = error.issues[0]
    const field = issue?.path.join('.')
    return {
      message: field
        ? `The crawl setting “${field}” is not valid: ${issue?.message ?? 'check its value'}.`
        : 'The crawl settings are not valid.',
      suggestion: 'Review the crawl options and correct the highlighted value.',
      technical: error.message,
    }
  }

  const raw = rawMessage(error)
  const technical = raw.replace(IPC_PREFIX, '')

  const nodeCode = findNodeCode(error)
  if (nodeCode && NODE_FILE_ERRORS[nodeCode]) {
    return { ...NODE_FILE_ERRORS[nodeCode], technical: `${nodeCode}: ${technical}` }
  }

  const chromium = /\b(ERR_[A-Z0-9_]+) \((-?\d+)\)/.exec(technical)
  if (chromium) {
    const known = CHROMIUM_ERRORS[chromium[1]!]
    return known
      ? { ...known, technical: `${chromium[1]} (${chromium[2]})` }
      : {
          message: 'The browser could not load this page.',
          suggestion: 'Try again later, or open the page in a browser to check it.',
          technical: `${chromium[1]} (${chromium[2]})`,
        }
  }

  if (/^Timed out after (\d+) seconds/.test(technical)) {
    const seconds = /(\d+)/.exec(technical)?.[1]
    return {
      message: `The page did not finish loading within ${seconds} seconds.`,
      suggestion: 'Increase the timeout in the crawl options and try again.',
      technical,
    }
  }

  if (technical === 'Blocked by robots.txt') {
    return { ...ROBOTS_BLOCKED, technical }
  }

  if (!(error instanceof Error) && typeof error !== 'string') {
    return { message: 'Something unexpected went wrong.', suggestion: 'Try again.' }
  }

  return { message: technical || 'Something unexpected went wrong.' }
}

/** Single-line text for the UI and CLI: the message followed by the suggestion. */
export function formatUserError(error: UserError): string {
  return [error.message, error.suggestion].filter(Boolean).join(' ')
}

function rawMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message
  }
  return typeof error === 'string' ? error : ''
}

function findNodeCode(error: unknown): string | undefined {
  let current: unknown = error
  for (let depth = 0; depth < 5 && current; depth += 1) {
    const code = (current as { code?: unknown }).code
    if (typeof code === 'string' && /^E[A-Z]+$/.test(code)) {
      return code
    }
    current = (current as { cause?: unknown }).cause
  }
  return undefined
}
