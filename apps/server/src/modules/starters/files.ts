import type { StarterId } from '@hangar/shared'

// The files of each starter (D72). Small on purpose: something that works on the first deploy,
// that a person can read in a minute and change into their own app.

const readme = (title: string, run: string, edit: string) => `# ${title}

Made with Hangar. Every push to the default branch deploys a new version.

## Run it on your computer

\`\`\`sh
${run}
\`\`\`

Then open http://localhost:8080.

## Make it yours

${edit}

Hangar builds the \`Dockerfile\` in this folder and gives the app a \`PORT\` to listen on.
`

const page = (title: string) => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${title}</title>
    <link rel="stylesheet" href="/style.css" />
  </head>
  <body>
    <main>
      <p class="tag">Running on Hangar</p>
      <h1>${title}</h1>
      <p>Change this page and push. Hangar builds it and swaps it in without a gap.</p>
    </main>
  </body>
</html>
`

const style = `:root {
  color-scheme: light dark;
  font-family: system-ui, sans-serif;
}
body {
  margin: 0;
  min-height: 100vh;
  display: grid;
  place-items: center;
  background: Canvas;
  color: CanvasText;
}
main {
  max-width: 36rem;
  padding: 2rem;
}
h1 {
  font-size: 2.5rem;
  margin: 0.25rem 0 1rem;
}
.tag {
  margin: 0;
  font-size: 0.85rem;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  opacity: 0.6;
}
`

const dockerignore = `.git
node_modules
__pycache__
*.log
`

export function starterFiles(id: StarterId, repoName: string): Record<string, string> {
  const title = repoName
  switch (id) {
    case 'node':
      return {
        'README.md': readme(
          title,
          'node server.js',
          'Edit `server.js`. Add packages with `npm install`; the Dockerfile installs them.',
        ),
        '.dockerignore': dockerignore,
        'package.json': `${JSON.stringify(
          {
            name: repoName.toLowerCase().replace(/[^a-z0-9-]/g, '-'),
            private: true,
            type: 'module',
            scripts: { start: 'node server.js' },
            engines: { node: '>=22' },
          },
          null,
          2,
        )}\n`,
        'server.js': `import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'

const port = Number(process.env.PORT ?? 8080)
const files = {
  '/': ['public/index.html', 'text/html; charset=utf-8'],
  '/style.css': ['public/style.css', 'text/css; charset=utf-8'],
}

createServer(async (request, response) => {
  const path = new URL(request.url ?? '/', 'http://localhost').pathname
  const file = files[path]
  if (!file) {
    response.writeHead(404, { 'content-type': 'text/plain' }).end('Not found')
    return
  }
  response.writeHead(200, { 'content-type': file[1] })
  response.end(await readFile(new URL(file[0], import.meta.url)))
}).listen(port, () => console.log(\`Listening on \${port}\`))
`,
        'public/index.html': page(title),
        'public/style.css': style,
        Dockerfile: `FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm install --omit=dev
COPY . .
USER node
ENV PORT=8080
EXPOSE 8080
CMD ["node", "server.js"]
`,
      }
    case 'python':
      return {
        'README.md': readme(
          title,
          'pip install -r requirements.txt && flask --app app run --port 8080',
          'Edit `app.py` and the page in `templates/`. Add packages to `requirements.txt`.',
        ),
        '.dockerignore': dockerignore,
        'requirements.txt': 'flask==3.1.*\ngunicorn==23.*\n',
        'app.py': `from flask import Flask, render_template

app = Flask(__name__, static_url_path="")


@app.get("/")
def home():
    return render_template("index.html", title=${JSON.stringify(title)})
`,
        'templates/index.html': page('{{ title }}'),
        'static/style.css': style,
        Dockerfile: `FROM python:3.13-slim
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PORT=8080
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
RUN useradd --create-home app
USER app
EXPOSE 8080
CMD ["sh", "-c", "exec gunicorn --bind 0.0.0.0:$PORT --workers 2 app:app"]
`,
      }
    case 'go':
      return {
        'README.md': readme(
          title,
          'go run .',
          'Edit `main.go`. The page is in `public/`, built into the program.',
        ),
        '.dockerignore': dockerignore,
        'go.mod': `module ${repoName.toLowerCase().replace(/[^a-z0-9._-]/g, '-')}\n\ngo 1.24\n`,
        'main.go': `package main

import (
	"embed"
	"io/fs"
	"log"
	"net/http"
	"os"
)

//go:embed public
var public embed.FS

func main() {
	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}
	files, err := fs.Sub(public, "public")
	if err != nil {
		log.Fatal(err)
	}
	http.Handle("/", http.FileServerFS(files))
	log.Printf("Listening on %s", port)
	log.Fatal(http.ListenAndServe(":"+port, nil))
}
`,
        'public/index.html': page(title),
        'public/style.css': style,
        Dockerfile: `FROM golang:1.24-alpine AS build
WORKDIR /src
COPY . .
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /app .

FROM alpine:3.22
COPY --from=build /app /app
USER nobody
ENV PORT=8080
EXPOSE 8080
CMD ["/app"]
`,
      }
    case 'static':
      return {
        'README.md': readme(
          title,
          'docker build -t site . && docker run --rm -p 8080:8080 site',
          'Edit the files in `site/`. Everything in that folder is served as it is.',
        ),
        '.dockerignore': dockerignore,
        'site/index.html': page(title),
        'site/style.css': style,
        Caddyfile: `{
	admin off
	auto_https off
}

:{$PORT:8080} {
	root * /srv
	encode
	file_server
}
`,
        Dockerfile: `FROM caddy:2.10-alpine
COPY Caddyfile /etc/caddy/Caddyfile
COPY site /srv
ENV PORT=8080
EXPOSE 8080
`,
      }
  }
}
