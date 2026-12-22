// What a request was after (D101), from its path, what follows the `?`, its answer, and what the
// visitor calls itself. Pure. Rules are kept narrow: a person who mistypes an address, or uses an
// app's own admin page, must never look like an attacker.
import type { AttackKind } from '@hangar/shared'

const RULES: [AttackKind, RegExp][] = [
  [
    'injection',
    /\$\{(?:jndi|env|lower|upper):|\bunion\s+(?:all\s+)?select\b|\binformation_schema\b|\b(?:pg_)?sleep\(\s*\d|\bwaitfor\s+delay\b|'\s*or\s+'?1'?\s*=\s*'?1|<script[\s>]|\bphp:\/\/(?:input|filter)|auto_prepend_file|[;|`]\s*(?:wget|curl|nc|bash|sh|chmod|busybox)\s/i,
  ],
  [
    'traversal',
    /(?:\.\.[/\\]){2,}|\/etc\/(?:passwd|shadow)\b|\/proc\/self\/|\bwin\.ini\b|\/windows\/system32/i,
  ],
]

const PATHS: [AttackKind, RegExp][] = [
  [
    'secrets',
    /^\/(?:[^?]*\/)?(?:\.env(?:[._][\w.-]*)?|\.aws(?:\/.*)?|\.ssh(?:\/.*)?|id_rsa|\.npmrc|\.htpasswd|\.docker\/config\.json|\.kube\/config|credentials\.json|secrets?\.(?:ya?ml|json)|wp-config\.php[\w.~-]*|appsettings\.json|\.vscode\/sftp\.json|sftp-config\.json)$/i,
  ],
  [
    'code',
    /^\/(?:[^?]*\/)?(?:\.git(?:\/.*|config)?|\.svn(?:\/.*)?|\.hg(?:\/.*)?|\.ds_store|(?:backup|dump|database|db|site|www)\.(?:sql|zip|tar\.gz|tgz|bak)|composer\.lock|\.idea(?:\/.*)?)$/i,
  ],
  [
    'exploit',
    /^\/(?:cgi-bin\/|boaform|hnap1|gponform|goform\/|setup\.cgi|vendor\/phpunit|_ignition\/|actuator(?:\/|$)|solr\/|owa\/|ecp\/|autodiscover\/|remote\/(?:login|fgt_lang)|manager\/html|server-status|jenkins\/script|struts|telescope\/requests|containers\/json|sdk$|evox\/|dana-na\/|geoserver\/|hudson|shell$|\+cscoe\+|nmaplowercheck)/i,
  ],
]

/** Real apps answer these for the people who run them: odd only when nothing is there. */
const PATHS_WHEN_REFUSED: [AttackKind, RegExp][] = [
  [
    'wordpress',
    /^\/(?:[^?]*\/)?(?:wp-login\.php|wp-admin(?:\/.*)?|xmlrpc\.php|wlwmanifest\.xml|wp-includes\/.*|wp-content\/.*\.php|wp-json\/wp\/v2\/users)$/i,
  ],
  [
    'admin',
    /^\/(?:phpmyadmin|pma|myadmin|mysql|dbadmin|adminer(?:\.php)?|phpinfo(?:\.php)?|info\.php|config\.php|admin\.php|administrator|webdav|cpanel|console\/login|druid\/|test\.php)(?:\/|$)/i,
  ],
]
const NOT_THERE = new Set([400, 403, 404, 405, 410])

/** Tools for finding or using weak spots. Plain libraries like curl are left out: people use them. */
const TOOLS =
  /sqlmap|nikto|nuclei|masscan|zgrab|nmap|wpscan|dirbuster|gobuster|feroxbuster|ffuf|acunetix|nessus|openvas|l9explore|l9tcpid|libredtail|hydra|metasploit|jndi:/i

const decoded = (text: string) => {
  let out = text.replace(/\+/g, ' ')
  // Twice: hiding `../` behind a second layer of encoding is a common trick.
  for (let i = 0; i < 2; i++) {
    out = out.replace(/%([0-9a-f]{2})/gi, (_, hex: string) =>
      String.fromCharCode(Number.parseInt(hex, 16)),
    )
  }
  return out
}

export function classify(request: {
  /** With whatever follows the `?`. */
  target: string
  status: number
  agent: string | null
}): AttackKind | null {
  // Long enough for any real attack, short enough that a huge address costs nothing.
  const whole = decoded(request.target.slice(0, 2000))
  for (const [kind, rule] of RULES) if (rule.test(whole)) return kind
  const path = decoded(request.target.slice(0, 2000).split('?')[0]!)
  for (const [kind, rule] of PATHS) if (rule.test(path)) return kind
  if (NOT_THERE.has(request.status)) {
    for (const [kind, rule] of PATHS_WHEN_REFUSED) if (rule.test(path)) return kind
  }
  if (request.agent && TOOLS.test(request.agent)) return 'scanner'
  return null
}
