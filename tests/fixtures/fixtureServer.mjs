import { createServer } from 'node:http'

const article = (title, links) =>
  `<!doctype html><title>${title}</title>
  <nav id="site-menu"><a href="/">Home</a><a href="/b">Guide</a><a href="/c">Topics</a></nav>
  <aside class="sidebar">Repeated site navigation, account links, and other boilerplate that should not repeat in reader output.</aside>
  <main>
    <article>
      <h1>${title}</h1>
      ${links}
      <p>This page provides the substantive educational content for ${title}. It contains several
      complete paragraphs so that conservative extraction can distinguish the primary article from
      the repeated navigation and sidebar blocks. Important details remain here instead of appearing
      in the surrounding template.</p>
      <p>The extraction policy preserves tables, images, captions, quotations, and code where those
      elements are selected. It is intentionally conservative: uncertain pages should fall back to
      full-page output rather than silently lose meaningful content.</p>
      <table><tr><th>Topic</th><td>${title}</td></tr></table>
    </article>
  </main>
  <footer>Repeated footer and copyright notice.</footer>`

const pages = {
  '/': article('A', '<a href="/b">B</a><a href="/c">C</a>'),
  '/b': article('B', '<a href="/d">D</a><a href="/">A</a>'),
  '/c': article('C', ''),
  '/d': article('D', ''),
}

const server = createServer((request, response) => {
  if (request.url === '/robots.txt') {
    response.writeHead(200, { 'content-type': 'text/plain' })
    response.end('User-agent: *\\nAllow: /\\n')
    return
  }
  const body = pages[request.url ?? '/']
  response.writeHead(body ? 200 : 404, { 'content-type': 'text/html; charset=utf-8' })
  response.end(body ?? '<title>Not Found</title>')
})

server.listen(4179, '127.0.0.1', () => {
  console.log('fixture server ready')
})
